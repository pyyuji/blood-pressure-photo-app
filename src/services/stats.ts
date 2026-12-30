import type { BloodPressureRecord } from '../types/record';

export interface PeriodAverage {
  days: number;
  count: number;
  systolic: number | null;
  diastolic: number | null;
  pulse: number | null;
}

export function computePeriodAverage(
  records: BloodPressureRecord[],
  days: number,
  now: Date = new Date(),
): PeriodAverage {
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const filtered = records.filter((r) => {
    const t = new Date(r.measured_at);
    return !Number.isNaN(t.getTime()) && t >= cutoff && t <= now;
  });

  if (filtered.length === 0) {
    return { days, count: 0, systolic: null, diastolic: null, pulse: null };
  }

  const sum = filtered.reduce(
    (acc, r) => ({
      systolic: acc.systolic + r.systolic,
      diastolic: acc.diastolic + r.diastolic,
      pulse: acc.pulse + r.pulse,
    }),
    { systolic: 0, diastolic: 0, pulse: 0 },
  );

  return {
    days,
    count: filtered.length,
    systolic: Math.round(sum.systolic / filtered.length),
    diastolic: Math.round(sum.diastolic / filtered.length),
    pulse: Math.round(sum.pulse / filtered.length),
  };
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export function validateRecordInput(input: {
  measured_at: string;
  systolic: string;
  diastolic: string;
  pulse: string;
}): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input.measured_at.trim()) {
    errors.push('測定日時を入力してください。');
  }

  const sys = Number(input.systolic);
  const dia = Number(input.diastolic);
  const pul = Number(input.pulse);

  if (!Number.isInteger(sys) || sys < 40 || sys > 260) {
    errors.push('最高血圧は 40〜260 の整数で入力してください。');
  }
  if (!Number.isInteger(dia) || dia < 40 || dia > 260) {
    errors.push('最低血圧は 40〜260 の整数で入力してください。');
  }
  if (!Number.isInteger(pul) || pul < 40 || pul > 260) {
    errors.push('脈拍は 40〜260 の整数で入力してください。');
  }

  if (errors.length === 0 && sys <= dia) {
    warnings.push(
      `最高血圧（${sys}）が最低血圧（${dia}）以下になっています。数値が入れ替わっていないか確認してください。`,
    );
  }

  return { errors, warnings };
}
