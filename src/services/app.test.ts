import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  BloodPressureDB,
  deleteRecord,
  importRecordsWithoutDuplicates,
  listRecordsDesc,
  saveRecord,
} from '../db/database';
import { buildCsvContent, parseImportedRecords } from './csv';
import { extractExifMeasuredAt, inferPeriodFromDatetime } from './exif';
import { assignReadingsFromCandidates, isValidReadingCandidate } from './photoAnalyzer';
import { recognizeSevenSegmentFromImageData } from './sevenSegment';
import { analyzePhotoWithVision } from './visionAnalyzer';
import { computePeriodAverage, validateRecordInput } from './stats';
import { filterRecordsByRange } from '../components/BloodPressureChart';
import type { BloodPressureRecord } from '../types/record';

describe('血圧候補の割り当て（ラベル優先・範囲フィルタ）', () => {
  it('最低血圧と脈拍が同値でも値が入れ替わらない', () => {
    const res = assignReadingsFromCandidates([
      { value: 124, label: 'systolic', rowIndex: 0 },
      { value: 83, label: 'diastolic', rowIndex: 1 },
      { value: 83, label: 'pulse', rowIndex: 2 },
    ]);
    expect(res).toEqual({ systolic: 124, diastolic: 83, pulse: 83 });
  });

  it('脈拍が最低血圧より大きい場合も大小順にならず表示順で保たれる', () => {
    const res = assignReadingsFromCandidates([
      { value: 128, rowIndex: 0 },
      { value: 76, rowIndex: 1 },
      { value: 88, rowIndex: 2 },
    ]);
    expect(res).toEqual({ systolic: 128, diastolic: 76, pulse: 88 });
  });

  it('型番651などの範囲外数値（40〜260外）を除外する', () => {
    expect(isValidReadingCandidate(651)).toBe(false);
    expect(isValidReadingCandidate(39)).toBe(false);
    expect(isValidReadingCandidate(120)).toBe(true);

    const res = assignReadingsFromCandidates([
      { value: 651, rowIndex: 3 },
      { value: 118, label: 'systolic', rowIndex: 0 },
      { value: 74, label: 'diastolic', rowIndex: 1 },
      { value: 66, label: 'pulse', rowIndex: 2 },
    ]);
    expect(res).toEqual({ systolic: 118, diastolic: 74, pulse: 66 });
  });
});

describe('EXIF・バリデーション・集計・CSV', () => {
  it('EXIFのない写真ではnullを返し現在時刻を入れない', async () => {
    const dummyBlob = new Blob(['not-a-jpeg-with-exif'], { type: 'image/jpeg' });
    const result = await extractExifMeasuredAt(dummyBlob);
    expect(result).toBeNull();
  });

  it('測定時刻から朝/夜を判定する', () => {
    expect(inferPeriodFromDatetime('2026-12-01T07:30')).toBe('morning');
    expect(inferPeriodFromDatetime('2026-12-01T21:15')).toBe('evening');
  });

  it('最高 <= 最低の入力で警告を返す', () => {
    const res = validateRecordInput({
      measured_at: '2026-12-01T07:30',
      systolic: '80',
      diastolic: '90',
      pulse: '70',
    });
    expect(res.errors).toHaveLength(0);
    expect(res.warnings).toHaveLength(1);
  });

  it('7日/30日平均とCSV生成が正しく動作する', () => {
    const now = new Date('2026-12-28T12:00:00');
    const records: BloodPressureRecord[] = [
      {
        id: '1',
        measured_at: '2026-12-27T07:00',
        period: 'morning',
        systolic: 120,
        diastolic: 80,
        pulse: 70,
        memo: 'ダミー1',
        source: 'manual',
        created_at: '2026-12-27T07:00:00.000Z',
        updated_at: '2026-12-27T07:00:00.000Z',
      },
      {
        id: '2',
        measured_at: '2026-12-10T21:00',
        period: 'evening',
        systolic: 130,
        diastolic: 86,
        pulse: 74,
        memo: 'ダミー2',
        source: 'manual',
        created_at: '2026-12-10T21:00:00.000Z',
        updated_at: '2026-12-10T21:00:00.000Z',
      },
    ];

    const avg7 = computePeriodAverage(records, 7, now);
    expect(avg7.count).toBe(1);
    expect(avg7.systolic).toBe(120);

    const avg30 = computePeriodAverage(records, 30, now);
    expect(avg30.count).toBe(2);
    expect(avg30.systolic).toBe(125);

    const csv = buildCsvContent(records);
    expect(csv).toContain('id,measured_at,period,systolic,diastolic,pulse');
    expect(csv).toContain('2026-12-27T07:00,morning,120,80,70,ダミー1');
  });
});

describe('IndexedDB CRUD', () => {
  it('追加・新しい順取得・更新・削除ができる', async () => {
    const testDb = new BloodPressureDB(`test-db-${Date.now()}`);
    const r1: BloodPressureRecord = {
      id: 'rec-1',
      measured_at: '2026-12-26T08:00',
      period: 'morning',
      systolic: 118,
      diastolic: 76,
      pulse: 68,
      memo: 'テスト',
      photo: new Blob(['dummy'], { type: 'image/jpeg' }),
      source: 'photo',
      created_at: '2026-12-26T08:00:00.000Z',
      updated_at: '2026-12-26T08:00:00.000Z',
    };
    const r2: BloodPressureRecord = {
      ...r1,
      id: 'rec-2',
      measured_at: '2026-12-27T21:00',
      period: 'evening',
      systolic: 122,
    };

    await saveRecord(r1, testDb);
    await saveRecord(r2, testDb);

    const list = await listRecordsDesc(testDb);
    expect(list.map((r) => r.id)).toEqual(['rec-2', 'rec-1']);

    await deleteRecord('rec-1', testDb);
    const afterDelete = await listRecordsDesc(testDb);
    expect(afterDelete.map((r) => r.id)).toEqual(['rec-2']);
  });

  it('CSV書き出し→読み込みで復元され、日時+値が重複する記録は増えない', async () => {
    const testDb = new BloodPressureDB(`test-import-${Date.now()}`);
    const dummy: BloodPressureRecord[] = [
      {
        id: 'imp-1',
        measured_at: '2026-12-25T07:30',
        period: 'morning',
        systolic: 122,
        diastolic: 78,
        pulse: 68,
        memo: '朝,ダミー',
        source: 'manual',
        created_at: '2026-12-25T07:30:00.000Z',
        updated_at: '2026-12-25T07:30:00.000Z',
      },
    ];
    const csv = buildCsvContent(dummy);
    const parsed = parseImportedRecords(csv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].memo).toBe('朝,ダミー');

    const first = await importRecordsWithoutDuplicates(parsed, testDb);
    expect(first).toEqual({ added: 1, skipped: 0 });

    const second = await importRecordsWithoutDuplicates(parsed, testDb);
    expect(second).toEqual({ added: 0, skipped: 1 });
  });

  it('JSON読み込みで復元でき、期間フィルタと7セグ失敗時フォールバックが動作する', () => {
    const json = JSON.stringify([
      {
        measured_at: '2026-12-20T21:00',
        period: 'evening',
        systolic: 126,
        diastolic: 82,
        pulse: 72,
      },
      {
        measured_at: '2026-10-01T07:00',
        period: 'morning',
        systolic: 130,
        diastolic: 84,
        pulse: 70,
      },
    ]);
    const parsed = parseImportedRecords(json);
    expect(parsed).toHaveLength(2);

    const now = new Date('2026-12-28T12:00:00');
    expect(filterRecordsByRange(parsed, '30d', now)).toHaveLength(1);
    expect(filterRecordsByRange(parsed, '90d', now)).toHaveLength(2);
    expect(filterRecordsByRange(parsed, 'all', now)).toHaveLength(2);

    const blank = new Uint8ClampedArray(100 * 100 * 4).fill(240);
    const fallback = recognizeSevenSegmentFromImageData({
      width: 100,
      height: 100,
      data: blank,
    });
    expect(fallback.systolic).toBeUndefined();
    expect(fallback.method).toBe('seven-segment');
  });

  it('Vision API読み取りは同値(83/83)を保持し、範囲外(651)を除外する', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ systolic: 128, diastolic: 83, pulse: 83 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const dummyBlob = new Blob(['dummy'], { type: 'image/jpeg' });
    const res = await analyzePhotoWithVision(
      dummyBlob,
      'https://example.workers.dev',
      mockFetch,
      { imageBase64: 'AAAA', mimeType: 'image/jpeg' },
    );
    expect(res).toMatchObject({
      systolic: 128,
      diastolic: 83,
      pulse: 83,
      method: 'vision',
    });

    const outOfRangeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ systolic: 651, diastolic: 78, pulse: 64 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    const filtered = await analyzePhotoWithVision(
      dummyBlob,
      'https://example.workers.dev',
      outOfRangeFetch,
      { imageBase64: 'AAAA', mimeType: 'image/jpeg' },
    );
    expect(filtered.systolic).toBeUndefined();
    expect(filtered.diastolic).toBe(78);
    expect(filtered.pulse).toBe(64);
  });
});
