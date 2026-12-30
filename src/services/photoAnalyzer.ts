import type {
  LabeledCandidate,
  PhotoAnalysisResult,
  PhotoAnalyzer,
} from '../types/record';

const MIN_VALID_VALUE = 40;
const MAX_VALID_VALUE = 260;

export function isValidReadingCandidate(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_VALID_VALUE && value <= MAX_VALID_VALUE;
}

/**
 * ラベル優先で血圧・脈拍を割り当て、ラベルが読めなかった項目のみ
 * A&D UA-651MR の表示順（上から最高・最低・脈拍）で補完する。
 * 大小順ソートは行わない（最低血圧と脈拍の同値・逆転を防ぐため）。
 */
export function assignReadingsFromCandidates(
  candidates: LabeledCandidate[],
): Pick<PhotoAnalysisResult, 'systolic' | 'diastolic' | 'pulse'> {
  const valid = candidates
    .filter((c) => isValidReadingCandidate(c.value))
    .sort((a, b) => a.rowIndex - b.rowIndex);

  const result: Pick<PhotoAnalysisResult, 'systolic' | 'diastolic' | 'pulse'> = {};
  const usedIndices = new Set<number>();

  valid.forEach((c, idx) => {
    if (c.label && result[c.label] === undefined) {
      result[c.label] = c.value;
      usedIndices.add(idx);
    }
  });

  const order: Array<'systolic' | 'diastolic' | 'pulse'> = [
    'systolic',
    'diastolic',
    'pulse',
  ];
  const remaining = valid.filter((_, idx) => !usedIndices.has(idx));

  for (const candidate of remaining) {
    const targetSlot = order[candidate.rowIndex];
    if (targetSlot && result[targetSlot] === undefined) {
      result[targetSlot] = candidate.value;
      continue;
    }
    const fallbackSlot = order.find((slot) => result[slot] === undefined);
    if (fallbackSlot) {
      result[fallbackSlot] = candidate.value;
    }
  }

  return result;
}

import { recognizeSevenSegmentFromImageData } from './sevenSegment';
import { analyzePhotoWithVision, getVisionSettings } from './visionAnalyzer';

async function extractResizedImageData(
  photo: Blob,
  maxSide = 600,
): Promise<{ width: number; height: number; data: Uint8ClampedArray } | null> {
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
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    return { width: imgData.width, height: imgData.height, data: imgData.data };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const sevenSegmentAnalyzer: PhotoAnalyzer = async (photo) => {
  const imageData = await extractResizedImageData(photo);
  if (!imageData) {
    return {
      method: 'manual',
      note: '写真を見ながら数値を入力してください。',
    };
  }
  return recognizeSevenSegmentFromImageData(imageData);
};

let activeAnalyzer: PhotoAnalyzer = sevenSegmentAnalyzer;

export function registerPhotoAnalyzer(analyzer: PhotoAnalyzer): void {
  activeAnalyzer = analyzer;
}

export async function analyzePhoto(photo: Blob): Promise<PhotoAnalysisResult> {
  const settings = getVisionSettings();
  if (settings.enabled && settings.endpointUrl.trim()) {
    try {
      return await analyzePhotoWithVision(photo, settings.endpointUrl);
    } catch {
      const local = await activeAnalyzer(photo);
      return {
        ...local,
        note: 'AI読み取りに接続できなかったため、端末内判定へ切り替えました。写真を見ながら確認・入力してください。',
      };
    }
  }
  return activeAnalyzer(photo);
}
