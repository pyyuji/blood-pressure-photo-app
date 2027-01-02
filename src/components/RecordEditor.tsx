import { useRef, useState } from 'react';
import type { BloodPressureRecord, Period } from '../types/record';
import {
  extractExifMeasuredAt,
  formatLocalDatetimeInput,
  inferPeriodFromDatetime,
} from '../services/exif';
import { analyzePhoto } from '../services/photoAnalyzer';
import {
  getVisionSettings,
  saveVisionSettings,
  type VisionSettings,
} from '../services/visionAnalyzer';
import { validateRecordInput } from '../services/stats';
import { PhotoThumbnail } from './PhotoThumbnail';

interface RecordEditorProps {
  initialRecord?: BloodPressureRecord;
  onSave: (record: BloodPressureRecord) => Promise<void>;
  onCancel: () => void;
}

export function RecordEditor({
  initialRecord,
  onSave,
  onCancel,
}: RecordEditorProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [photo, setPhoto] = useState<Blob | undefined>(initialRecord?.photo);
  const [measuredAt, setMeasuredAt] = useState<string>(
    initialRecord?.measured_at ?? '',
  );
  const [period, setPeriod] = useState<Period>(
    initialRecord?.period ?? 'morning',
  );
  const [systolic, setSystolic] = useState<string>(
    initialRecord ? String(initialRecord.systolic) : '',
  );
  const [diastolic, setDiastolic] = useState<string>(
    initialRecord ? String(initialRecord.diastolic) : '',
  );
  const [pulse, setPulse] = useState<string>(
    initialRecord ? String(initialRecord.pulse) : '',
  );
  const [memo, setMemo] = useState<string>(initialRecord?.memo ?? '');
  const [exifMessage, setExifMessage] = useState<string>('');
  const [analyzerNote, setAnalyzerNote] = useState<string>('');
  const [errors, setErrors] = useState<string[]>([]);
  const [pendingWarning, setPendingWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [visionSettings, setVisionSettings] = useState<VisionSettings>(() =>
    getVisionSettings(),
  );

  function updateVisionSettings(next: VisionSettings) {
    setVisionSettings(next);
    saveVisionSettings(next);
  }

  async function handleFileSelected(
    file: File | undefined,
    isCameraCapture: boolean,
  ) {
    if (!file) return;
    setPhoto(file);
    setErrors([]);
    setAnalyzing(true);
    setAnalyzerNote(
      visionSettings.enabled && visionSettings.endpointUrl.trim()
        ? 'AIで読み取り中...'
        : '写真を解析中...',
    );

    try {
      const [exifDatetime, analysis] = await Promise.all([
        extractExifMeasuredAt(file),
        analyzePhoto(file),
      ]);

      if (exifDatetime) {
        setMeasuredAt(exifDatetime);
        setPeriod(inferPeriodFromDatetime(exifDatetime));
        setExifMessage('写真のEXIFから撮影日時を入力しました。');
      } else if (isCameraCapture) {
        const capturedAt = formatLocalDatetimeInput(new Date());
        setMeasuredAt(capturedAt);
        setPeriod(inferPeriodFromDatetime(capturedAt));
        setExifMessage(
          'アプリで撮影した日時を入力しました。必要に応じて修正できます。',
        );
      } else {
        setExifMessage(
          'EXIF撮影日時が見つかりませんでした。測定日時を手入力してください。',
        );
      }

      if (analysis.systolic !== undefined) setSystolic(String(analysis.systolic));
      if (analysis.diastolic !== undefined)
        setDiastolic(String(analysis.diastolic));
      if (analysis.pulse !== undefined) setPulse(String(analysis.pulse));
      setAnalyzerNote(analysis.note ?? '');
    } finally {
      setAnalyzing(false);
    }
  }

  function handleMeasuredAtChange(value: string) {
    setMeasuredAt(value);
    if (value) {
      setPeriod(inferPeriodFromDatetime(value));
    }
  }

  async function commitSave() {
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const record: BloodPressureRecord = {
        id: initialRecord?.id ?? crypto.randomUUID(),
        measured_at: measuredAt,
        period,
        systolic: Number(systolic),
        diastolic: Number(diastolic),
        pulse: Number(pulse),
        memo: memo.trim(),
        photo,
        source: photo ? 'photo' : 'manual',
        created_at: initialRecord?.created_at ?? nowIso,
        updated_at: nowIso,
      };
      await onSave(record);
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validation = validateRecordInput({
      measured_at: measuredAt,
      systolic,
      diastolic,
      pulse,
    });
    setErrors(validation.errors);
    if (validation.errors.length > 0) return;

    if (validation.warnings.length > 0) {
      setPendingWarning(validation.warnings[0]);
      return;
    }

    await commitSave();
  }

  return (
    <form className="editor-section" onSubmit={handleSubmit}>
      <div className="app-header">
        <h2 className="app-title">
          {initialRecord ? '記録を編集' : '血圧を記録（確認して保存）'}
        </h2>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onCancel}
        >
          戻る
        </button>
      </div>

      <div className="card editor-section">
        <div className="photo-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => cameraInputRef.current?.click()}
          >
            カメラで撮影
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => galleryInputRef.current?.click()}
          >
            写真を選ぶ
          </button>
        </div>

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only-input"
          onChange={(e) => {
            void handleFileSelected(e.target.files?.[0], true);
            e.target.value = '';
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="sr-only-input"
          onChange={(e) => {
            void handleFileSelected(e.target.files?.[0], false);
            e.target.value = '';
          }}
        />

        {photo && (
          <>
            <div className="photo-preview-box">
              <PhotoThumbnail
                blob={photo}
                alt="血圧計の表示写真"
                className="photo-preview-img"
              />
            </div>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setPhoto(undefined)}
            >
              写真を外す
            </button>
          </>
        )}

        {exifMessage && <div className="alert alert-info">{exifMessage}</div>}
        {analyzerNote && <div className="alert alert-info">{analyzerNote}</div>}

        <details className="vision-settings">
          <summary className="vision-summary">
            AI読み取り設定（{visionSettings.enabled ? 'ON・外部送信' : 'OFF・端末内のみ'}）
          </summary>
          <div className="vision-body">
            <label className="vision-checkbox">
              <input
                type="checkbox"
                checked={visionSettings.enabled}
                onChange={(e) =>
                  updateVisionSettings({
                    ...visionSettings,
                    enabled: e.target.checked,
                  })
                }
              />
              <span>
                AI読み取りを使う（写真を外部の中継サーバー経由でGeminiへ送信することに同意する）
              </span>
            </label>
            {visionSettings.enabled && (
              <div className="field-group">
                <label className="field-label" htmlFor="vision-endpoint">
                  中継サーバーURL（Cloudflare Workers）
                </label>
                <input
                  id="vision-endpoint"
                  type="url"
                  className="input"
                  placeholder="https://blood-pressure-vision-proxy.xxx.workers.dev"
                  value={visionSettings.endpointUrl}
                  onChange={(e) =>
                    updateVisionSettings({
                      ...visionSettings,
                      endpointUrl: e.target.value,
                    })
                  }
                />
              </div>
            )}
          </div>
        </details>
      </div>

      <div className="card editor-section">
        <div className="field-group">
          <label className="field-label" htmlFor="measured-at">
            測定日時
          </label>
          <input
            id="measured-at"
            type="datetime-local"
            className="input"
            value={measuredAt}
            onChange={(e) => handleMeasuredAtChange(e.target.value)}
            required
          />
        </div>

        <div className="field-group">
          <span className="field-label">区分</span>
          <div className="period-toggle">
            <button
              type="button"
              className={`period-btn ${period === 'morning' ? 'active' : ''}`}
              onClick={() => setPeriod('morning')}
            >
              朝
            </button>
            <button
              type="button"
              className={`period-btn ${period === 'evening' ? 'active' : ''}`}
              onClick={() => setPeriod('evening')}
            >
              夜
            </button>
          </div>
        </div>

        <div className="numbers-grid">
          <div className="field-group">
            <label className="field-label" htmlFor="systolic">
              最高血圧
            </label>
            <input
              id="systolic"
              type="number"
              inputMode="numeric"
              min={40}
              max={260}
              placeholder="120"
              className="input input-number"
              value={systolic}
              onChange={(e) => setSystolic(e.target.value)}
              required
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="diastolic">
              最低血圧
            </label>
            <input
              id="diastolic"
              type="number"
              inputMode="numeric"
              min={40}
              max={260}
              placeholder="80"
              className="input input-number"
              value={diastolic}
              onChange={(e) => setDiastolic(e.target.value)}
              required
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="pulse">
              脈拍
            </label>
            <input
              id="pulse"
              type="number"
              inputMode="numeric"
              min={40}
              max={260}
              placeholder="70"
              className="input input-number"
              value={pulse}
              onChange={(e) => setPulse(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="memo">
            メモ（任意）
          </label>
          <input
            id="memo"
            type="text"
            className="input"
            placeholder="測定時の状況など"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
          />
        </div>

        {errors.length > 0 && (
          <div className="alert alert-error">
            {errors.map((err) => (
              <div key={err}>{err}</div>
            ))}
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary btn-block"
          disabled={saving || analyzing}
        >
          {saving ? '保存中...' : analyzing ? '読み取り中...' : '確認して保存する'}
        </button>
      </div>

      {pendingWarning && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="alert alert-warning">{pendingWarning}</div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPendingWarning(null)}
            >
              戻って修正する
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                setPendingWarning(null);
                await commitSave();
              }}
            >
              この数値で保存する
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
