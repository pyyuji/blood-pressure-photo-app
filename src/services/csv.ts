import type { BloodPressureRecord } from '../types/record';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(records: BloodPressureRecord[]): string {
  const header = [
    'id',
    'measured_at',
    'period',
    'systolic',
    'diastolic',
    'pulse',
    'memo',
    'source',
    'created_at',
    'updated_at',
  ].join(',');

  const rows = records.map((r) =>
    [
      r.id,
      r.measured_at,
      r.period,
      r.systolic,
      r.diastolic,
      r.pulse,
      r.memo,
      r.source,
      r.created_at,
      r.updated_at,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export function buildCsvFilename(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `blood-pressure-${yyyy}-${mm}-${dd}.csv`;
}

export async function exportRecordsCsv(
  records: BloodPressureRecord[],
  now: Date = new Date(),
): Promise<'shared' | 'downloaded'> {
  const csv = buildCsvContent(records);
  const filename = buildCsvFilename(now);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const file = new File([blob], filename, { type: 'text/csv' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({
      files: [file],
      title: '血圧フォト記録 CSV',
    });
    return 'shared';
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}

function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function normalizeRecordObject(
  raw: Record<string, unknown>,
): BloodPressureRecord | null {
  const measuredAt = String(raw.measured_at ?? '').trim();
  const systolic = Number(raw.systolic);
  const diastolic = Number(raw.diastolic);
  const pulse = Number(raw.pulse);

  if (
    !measuredAt ||
    !Number.isInteger(systolic) ||
    systolic < 40 ||
    systolic > 260 ||
    !Number.isInteger(diastolic) ||
    diastolic < 40 ||
    diastolic > 260 ||
    !Number.isInteger(pulse) ||
    pulse < 40 ||
    pulse > 260
  ) {
    return null;
  }

  const periodRaw = String(raw.period ?? '').trim();
  const period =
    periodRaw === 'evening' || periodRaw === '夜' ? 'evening' : 'morning';

  const sourceRaw = String(raw.source ?? '').trim();
  const source = sourceRaw === 'photo' ? 'photo' : 'manual';

  const nowIso = new Date().toISOString();
  const id = String(raw.id ?? '').trim() || crypto.randomUUID();

  return {
    id,
    measured_at: measuredAt,
    period,
    systolic,
    diastolic,
    pulse,
    memo: String(raw.memo ?? '').trim(),
    source,
    created_at: String(raw.created_at ?? '').trim() || nowIso,
    updated_at: String(raw.updated_at ?? '').trim() || nowIso,
  };
}

export function parseImportedRecords(text: string): BloodPressureRecord[] {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed: unknown = JSON.parse(trimmed);
    const items = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' &&
          parsed !== null &&
          Array.isArray((parsed as { records?: unknown }).records)
        ? (parsed as { records: unknown[] }).records
        : [];

    return items
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === 'object' && item !== null,
      )
      .map(normalizeRecordObject)
      .filter((r): r is BloodPressureRecord => r !== null);
  }

  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim());
  const records: BloodPressureRecord[] = [];

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    const normalized = normalizeRecordObject(obj);
    if (normalized) {
      records.push(normalized);
    }
  }
  return records;
}
