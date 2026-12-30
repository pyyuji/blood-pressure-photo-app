export type Period = 'morning' | 'evening';

export type RecordSource = 'photo' | 'manual';

export interface BloodPressureRecord {
  id: string;
  /** ローカル日時文字列 (YYYY-MM-DDTHH:mm) */
  measured_at: string;
  period: Period;
  systolic: number;
  diastolic: number;
  pulse: number;
  memo: string;
  photo?: Blob;
  source: RecordSource;
  created_at: string;
  updated_at: string;
}

export interface PhotoAnalysisResult {
  systolic?: number;
  diastolic?: number;
  pulse?: number;
  confidence?: number;
  method: 'manual' | 'seven-segment' | 'vision';
  note?: string;
}

export type PhotoAnalyzer = (photo: Blob) => Promise<PhotoAnalysisResult>;

export interface LabeledCandidate {
  value: number;
  label?: 'systolic' | 'diastolic' | 'pulse';
  /** 上からの行位置（0始まり） */
  rowIndex: number;
}
