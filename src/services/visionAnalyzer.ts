import type { PhotoAnalysisResult } from '../types/record';
import { isValidReadingCandidate } from './photoAnalyzer';

const SETTINGS_KEY = 'bp_vision_settings';

export interface VisionSettings {
  enabled: boolean;
  endpointUrl: string;
}

export function getVisionSettings(): VisionSettings {
  if (typeof localStorage === 'undefined') {
    return { enabled: false, endpointUrl: '' };
  }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { enabled: false, endpointUrl: '' };
    const parsed = JSON.parse(raw) as Partial<VisionSettings>;
    return {
      enabled: Boolean(parsed.enabled),
      endpointUrl: typeof parsed.endpointUrl === 'string' ? parsed.endpointUrl : '',
    };
  } catch {
    return { enabled: false, endpointUrl: '' };
  }
}

export function saveVisionSettings(settings: VisionSettings): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

async function compressPhotoToJpegBase64(
  photo: Blob,
  maxSide = 800,
): Promise<{ imageBase64: string; mimeType: string } | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  const url = URL.createObjectURL(photo);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
      el.src = url;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (srcW === 0 || srcH === 0) return null;

    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    return {
      imageBase64: dataUrl.slice(commaIdx + 1),
      mimeType: 'image/jpeg',
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function analyzePhotoWithVision(
  photo: Blob,
  endpointUrl: string,
  fetchFn: typeof fetch = fetch,
  preEncoded?: { imageBase64: string; mimeType: string },
): Promise<PhotoAnalysisResult> {
  const payload = preEncoded ?? (await compressPhotoToJpegBase64(photo));
  if (!payload) {
    throw new Error('画像の変換に失敗しました');
  }

  const res = await fetchFn(endpointUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`AIサーバー応答エラー (${res.status})`);
  }

  const data = (await res.json()) as {
    systolic?: unknown;
    diastolic?: unknown;
    pulse?: unknown;
  };

  const result: PhotoAnalysisResult = {
    method: 'vision',
  };

  if (typeof data.systolic === 'number' && isValidReadingCandidate(data.systolic)) {
    result.systolic = data.systolic;
  }
  if (typeof data.diastolic === 'number' && isValidReadingCandidate(data.diastolic)) {
    result.diastolic = data.diastolic;
  }
  if (typeof data.pulse === 'number' && isValidReadingCandidate(data.pulse)) {
    result.pulse = data.pulse;
  }

  const count = [result.systolic, result.diastolic, result.pulse].filter(
    (v) => v !== undefined,
  ).length;
  result.confidence = count / 3;
  result.note =
    count > 0
      ? 'AI読み取りで候補を入力しました。写真と見比べて確認・修正してください。'
      : 'AI読み取りで数値を特定できませんでした。手入力してください。';

  return result;
}
