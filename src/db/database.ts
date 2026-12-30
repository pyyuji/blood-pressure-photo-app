import Dexie, { type Table } from 'dexie';
import type { BloodPressureRecord } from '../types/record';

export class BloodPressureDB extends Dexie {
  records!: Table<BloodPressureRecord, string>;

  constructor(name = 'BloodPressurePhotoDB') {
    super(name);
    this.version(1).stores({
      records: 'id, measured_at, period, created_at',
    });
  }
}

export const db = new BloodPressureDB();

export async function listRecordsDesc(
  database: BloodPressureDB = db,
): Promise<BloodPressureRecord[]> {
  const all = await database.records.toArray();
  return all.sort((a, b) => b.measured_at.localeCompare(a.measured_at));
}

export async function saveRecord(
  record: BloodPressureRecord,
  database: BloodPressureDB = db,
): Promise<void> {
  await database.records.put(record);
}

export async function deleteRecord(
  id: string,
  database: BloodPressureDB = db,
): Promise<void> {
  await database.records.delete(id);
}

export function buildDuplicateKey(
  record: Pick<
    BloodPressureRecord,
    'measured_at' | 'systolic' | 'diastolic' | 'pulse'
  >,
): string {
  return `${record.measured_at}|${record.systolic}|${record.diastolic}|${record.pulse}`;
}

export async function importRecordsWithoutDuplicates(
  incoming: BloodPressureRecord[],
  database: BloodPressureDB = db,
): Promise<{ added: number; skipped: number }> {
  const existing = await database.records.toArray();
  const seenKeys = new Set(existing.map(buildDuplicateKey));

  const toAdd: BloodPressureRecord[] = [];
  let skipped = 0;

  for (const r of incoming) {
    const key = buildDuplicateKey(r);
    if (seenKeys.has(key)) {
      skipped++;
      continue;
    }
    seenKeys.add(key);
    toAdd.push(r);
  }

  if (toAdd.length > 0) {
    await database.records.bulkPut(toAdd);
  }

  return { added: toAdd.length, skipped };
}
