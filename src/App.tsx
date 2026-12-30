import { useCallback, useEffect, useRef, useState } from 'react';
import type { BloodPressureRecord } from './types/record';
import {
  deleteRecord,
  importRecordsWithoutDuplicates,
  listRecordsDesc,
  saveRecord,
} from './db/database';
import { computePeriodAverage } from './services/stats';
import { exportRecordsCsv, parseImportedRecords } from './services/csv';
import { BloodPressureChart } from './components/BloodPressureChart';
import { PhotoThumbnail } from './components/PhotoThumbnail';
import { RecordEditor } from './components/RecordEditor';

function formatDisplayDate(measuredAt: string): string {
  if (!measuredAt) return '日時未設定';
  return measuredAt.replace('T', ' ');
}

export function App() {
  const importInputRef = useRef<HTMLInputElement>(null);
  const [records, setRecords] = useState<BloodPressureRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingRecord, setEditingRecord] =
    useState<BloodPressureRecord | undefined>(undefined);
  const [deletingTarget, setDeletingTarget] =
    useState<BloodPressureRecord | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<Blob | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listRecordsDesc();
      setRecords(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const avg7 = computePeriodAverage(records, 7);
  const avg30 = computePeriodAverage(records, 30);

  async function handleSave(record: BloodPressureRecord) {
    await saveRecord(record);
    await reload();
    setMode('list');
    setEditingRecord(undefined);
    setStatusMessage('記録を端末内に保存しました。');
  }

  async function handleDeleteConfirm() {
    if (!deletingTarget) return;
    await deleteRecord(deletingTarget.id);
    setDeletingTarget(null);
    await reload();
    setStatusMessage('記録と写真を削除しました。');
  }

  async function handleExportCsv() {
    if (records.length === 0) return;
    try {
      const result = await exportRecordsCsv(records);
      setStatusMessage(
        result === 'shared'
          ? 'CSVを共有シートへ渡しました。'
          : 'CSVファイルをダウンロードしました。',
      );
    } catch {
      setStatusMessage('CSVの書き出しをキャンセルしました。');
    }
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportedRecords(text);
      if (parsed.length === 0) {
        setStatusMessage('読み込める有効な記録が見つかりませんでした。');
        return;
      }
      const { added, skipped } = await importRecordsWithoutDuplicates(parsed);
      await reload();
      setStatusMessage(
        `${added}件の記録を読み込みました（重複スキップ: ${skipped}件）。`,
      );
    } catch {
      setStatusMessage('ファイルの読み込みに失敗しました。CSVまたはJSON形式を確認してください。');
    }
  }

  if (mode === 'create' || mode === 'edit') {
    return (
      <main className="app-shell">
        <RecordEditor
          initialRecord={mode === 'edit' ? editingRecord : undefined}
          onSave={handleSave}
          onCancel={() => {
            setMode('list');
            setEditingRecord(undefined);
          }}
        />
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <h1 className="app-title">血圧フォト記録</h1>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            setStatusMessage('');
            setMode('create');
          }}
        >
          ＋ 記録する
        </button>
      </header>

      <section className="summary-grid" aria-label="期間平均">
        <div className="card">
          <div className="summary-label">直近7日平均（{avg7.count}件）</div>
          <div className="summary-values">
            {avg7.systolic !== null ? `${avg7.systolic}/${avg7.diastolic}` : '--/--'}
          </div>
          <div className="summary-sub">
            脈拍 {avg7.pulse !== null ? avg7.pulse : '--'}
          </div>
        </div>

        <div className="card">
          <div className="summary-label">直近30日平均（{avg30.count}件）</div>
          <div className="summary-values">
            {avg30.systolic !== null
              ? `${avg30.systolic}/${avg30.diastolic}`
              : '--/--'}
          </div>
          <div className="summary-sub">
            脈拍 {avg30.pulse !== null ? avg30.pulse : '--'}
          </div>
        </div>
      </section>

      <BloodPressureChart records={records} />

      <div className="toolbar">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{ flex: 1 }}
          disabled={records.length === 0}
          onClick={() => void handleExportCsv()}
        >
          CSV書き出し（{records.length}件）
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{ flex: 1 }}
          onClick={() => importInputRef.current?.click()}
        >
          CSV/JSON読み込み
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept=".csv,.json,text/csv,application/json"
          className="sr-only-input"
          onChange={(e) => {
            void handleImportFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      {statusMessage && (
        <div className="alert alert-info" style={{ marginBottom: 14 }}>
          {statusMessage}
        </div>
      )}

      {loading ? (
        <div className="card empty-state">読み込み中...</div>
      ) : records.length === 0 ? (
        <div className="card empty-state">
          まだ記録がありません。下の「記録する」から追加できます。
        </div>
      ) : (
        <section className="record-list" aria-label="記録一覧">
          {records.map((r) => (
            <article key={r.id} className="card record-card">
              <div className="record-top">
                <span className="record-date">
                  {formatDisplayDate(r.measured_at)}
                </span>
                <span
                  className={`badge ${
                    r.period === 'morning' ? 'badge-morning' : 'badge-evening'
                  }`}
                >
                  {r.period === 'morning' ? '朝' : '夜'}
                </span>
              </div>

              <div className="record-body">
                <div className="record-numbers">
                  <span className="bp-main">
                    {r.systolic}/{r.diastolic}
                  </span>
                  <span className="pulse-main">脈拍 {r.pulse}</span>
                </div>
                {r.photo && (
                  <PhotoThumbnail
                    blob={r.photo}
                    alt="血圧計写真"
                    className="thumb"
                    onClick={() => setPreviewPhoto(r.photo ?? null)}
                  />
                )}
              </div>

              {r.memo && <p className="record-memo">{r.memo}</p>}

              <div className="record-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setEditingRecord(r);
                    setMode('edit');
                  }}
                >
                  編集
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setDeletingTarget(r)}
                >
                  削除
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      <button
        type="button"
        className="btn btn-primary floating-cta"
        onClick={() => {
          setStatusMessage('');
          setMode('create');
        }}
      >
        記録する
      </button>

      {deletingTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3 style={{ margin: 0, fontSize: 18 }}>記録を削除しますか？</h3>
            <p style={{ margin: 0, fontSize: 14, color: '#475569' }}>
              {formatDisplayDate(deletingTarget.measured_at)}（
              {deletingTarget.systolic}/{deletingTarget.diastolic}）と添付写真も端末から削除されます。
            </p>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void handleDeleteConfirm()}
            >
              削除する
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDeletingTarget(null)}
            >
              キャンセル
            </button>
          </div>
        </div>
      )}

      {previewPhoto && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewPhoto(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <PhotoThumbnail
              blob={previewPhoto}
              alt="血圧計写真（拡大）"
              className="modal-img"
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPreviewPhoto(null)}
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
export default App;
