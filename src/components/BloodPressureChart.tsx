import { useMemo, useState } from 'react';
import type { BloodPressureRecord } from '../types/record';

export type ChartRange = '7d' | '30d' | '90d' | 'all';

interface BloodPressureChartProps {
  records: BloodPressureRecord[];
}

const RANGE_OPTIONS: Array<{ key: ChartRange; label: string; days?: number }> = [
  { key: '7d', label: '7日', days: 7 },
  { key: '30d', label: '30日', days: 30 },
  { key: '90d', label: '90日', days: 90 },
  { key: 'all', label: '全期間' },
];

export function filterRecordsByRange(
  records: BloodPressureRecord[],
  range: ChartRange,
  now: Date = new Date(),
): BloodPressureRecord[] {
  const opt = RANGE_OPTIONS.find((o) => o.key === range);
  const cutoff = opt?.days
    ? new Date(now.getTime() - opt.days * 24 * 60 * 60 * 1000)
    : null;

  return records
    .filter((r) => {
      if (!cutoff) return true;
      const t = new Date(r.measured_at);
      return !Number.isNaN(t.getTime()) && t >= cutoff && t <= now;
    })
    .sort((a, b) => a.measured_at.localeCompare(b.measured_at));
}

function formatShortDate(measuredAt: string): string {
  const m = measuredAt.match(/^\d{4}-(\d{2})-(\d{2})/);
  if (!m) return measuredAt.slice(0, 5);
  return `${Number(m[1])}/${Number(m[2])}`;
}

export function BloodPressureChart({ records }: BloodPressureChartProps) {
  const [range, setRange] = useState<ChartRange>('30d');

  const points = useMemo(
    () => filterRecordsByRange(records, range),
    [records, range],
  );

  const width = 360;
  const height = 190;
  const padLeft = 34;
  const padRight = 12;
  const padTop = 14;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const { minY, maxY, yTicks } = useMemo(() => {
    if (points.length === 0) {
      return { minY: 40, maxY: 180, yTicks: [60, 100, 140, 180] };
    }
    let lo = 260;
    let hi = 40;
    for (const p of points) {
      lo = Math.min(lo, p.diastolic, p.pulse);
      hi = Math.max(hi, p.systolic, p.pulse);
    }
    const minVal = Math.max(30, Math.floor((lo - 10) / 20) * 20);
    const maxVal = Math.min(260, Math.ceil((hi + 10) / 20) * 20);
    const ticks: number[] = [];
    for (let v = minVal; v <= maxVal; v += 20) {
      ticks.push(v);
    }
    if (ticks.length > 5) {
      return {
        minY: minVal,
        maxY: maxVal,
        yTicks: ticks.filter((_, idx) => idx % 2 === 0 || idx === ticks.length - 1),
      };
    }
    return { minY: minVal, maxY: maxVal, yTicks: ticks };
  }, [points]);

  const getX = (idx: number): number => {
    if (points.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (points.length - 1)) * plotW;
  };

  const getY = (val: number): number => {
    const span = Math.max(1, maxY - minY);
    return padTop + plotH - ((val - minY) / span) * plotH;
  };

  const buildPath = (getter: (r: BloodPressureRecord) => number): string =>
    points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${getX(idx).toFixed(1)},${getY(getter(p)).toFixed(1)}`)
      .join(' ');

  return (
    <section className="card chart-card" aria-label="血圧・脈拍の推移グラフ">
      <div className="chart-header">
        <span className="chart-title">推移グラフ</span>
        <div className="chart-range-tabs" role="tablist" aria-label="表示期間">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={range === opt.key}
              className={`range-tab ${range === opt.key ? 'active' : ''}`}
              onClick={() => setRange(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {points.length === 0 ? (
        <div className="chart-empty">この期間の記録はありません</div>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="chart-svg"
            role="img"
            aria-label="最高血圧・最低血圧・脈拍の折れ線グラフ"
          >
            {yTicks.map((tick) => {
              const y = getY(tick);
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 6}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="#64748b"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            <path
              d={buildPath((r) => r.systolic)}
              fill="none"
              stroke="#dc2626"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d={buildPath((r) => r.diastolic)}
              fill="none"
              stroke="#0284c7"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d={buildPath((r) => r.pulse)}
              fill="none"
              stroke="#16a34a"
              strokeWidth="1.8"
              strokeDasharray="4 3"
              strokeLinejoin="round"
            />

            {points.map((p, idx) => {
              const cx = getX(idx);
              return (
                <g key={p.id}>
                  <circle cx={cx} cy={getY(p.systolic)} r="3" fill="#dc2626" />
                  <circle cx={cx} cy={getY(p.diastolic)} r="3" fill="#0284c7" />
                  <circle cx={cx} cy={getY(p.pulse)} r="2.5" fill="#16a34a" />
                </g>
              );
            })}

            <text
              x={padLeft}
              y={height - 6}
              textAnchor="start"
              fontSize="10"
              fill="#64748b"
            >
              {formatShortDate(points[0].measured_at)}
            </text>
            {points.length > 1 && (
              <text
                x={width - padRight}
                y={height - 6}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
              >
                {formatShortDate(points[points.length - 1].measured_at)}
              </text>
            )}
          </svg>

          <div className="chart-legend">
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#dc2626' }} />
              最高
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0284c7' }} />
              最低
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#16a34a' }} />
              脈拍
            </span>
          </div>
        </>
      )}
    </section>
  );
}
