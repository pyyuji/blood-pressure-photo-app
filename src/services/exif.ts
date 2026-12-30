import exifr from 'exifr';
import type { Period } from '../types/record';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDatetimeInput(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate(),
  )}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * 写真のEXIFから撮影日時（YYYY-MM-DDTHH:mm）を抽出する。
 * EXIFが存在しない場合は現在時刻を入れず null を返す。
 */
export async function extractExifMeasuredAt(file: Blob): Promise<string | null> {
  try {
    const parsed = await exifr.parse(file, {
      pick: ['DateTimeOriginal', 'CreateDate', 'ModifyDate'],
    });
    if (!parsed) return null;

    const rawDate: unknown =
      parsed.DateTimeOriginal ?? parsed.CreateDate ?? parsed.ModifyDate;

    if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
      return formatLocalDatetimeInput(rawDate);
    }
    if (typeof rawDate === 'string') {
      const normalized = rawDate
        .trim()
        .replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3')
        .replace(' ', 'T');
      const d = new Date(normalized);
      if (!Number.isNaN(d.getTime())) {
        return formatLocalDatetimeInput(d);
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 測定時刻から朝／夜を自動判定する（4:00〜15:59を朝、それ以外を夜）。
 */
export function inferPeriodFromDatetime(measuredAt: string): Period {
  const match = measuredAt.match(/T(\d{2}):/);
  if (!match) return 'morning';
  const hour = Number(match[1]);
  return hour >= 4 && hour < 16 ? 'morning' : 'evening';
}
