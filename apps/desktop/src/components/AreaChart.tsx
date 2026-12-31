import { useId, useMemo, useRef, useState } from "react";
import { TIME_RANGES, downsamplePoints, type TimeRange } from "@portfolio/core";
import { buildMonotonePath, type SvgPoint } from "./chartMath.ts";
import type { ScrubState } from "./HeroHeader.tsx";

export interface ChartDatum {
  date: string;
  returnPct: number;
  eurValue: number | null;
  navValue: number | null;
}

interface AreaChartProps {
  points: readonly ChartDatum[];
  range: TimeRange;
  onRangeChange: (range: TimeRange) => void;
  onScrub: (state: ScrubState | null) => void;
  isPositive: boolean;
}

const VIEW_W = 356;
const VIEW_H = 128;
const PAD_X = 6;
const PAD_TOP = 10;
const PAD_BOTTOM = 10;

export function AreaChart({ points, range, onRangeChange, onScrub, isPositive }: AreaChartProps) {
  const gradId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const sampled = useMemo(() => downsamplePoints(points, 120), [points]);
  const strokeColor = isPositive ? "#30D158" : "#FF453A";

  const geometry = useMemo(() => {
    if (sampled.length === 0) {
      return { linePath: "", areaPath: "", coords: [] as SvgPoint[], zeroY: VIEW_H / 2 };
    }

    const values = sampled.map((p) => p.returnPct);
    const minVal = Math.min(0, ...values);
    const maxVal = Math.max(0, ...values);
    const rawSpan = maxVal - minVal;
    const span = rawSpan < 0.05 ? 1 : rawSpan;
    const paddedMin = minVal - span * 0.08;
    const paddedMax = maxVal + span * 0.08;
    const paddedSpan = paddedMax - paddedMin;

    const plotW = VIEW_W - PAD_X * 2;
    const plotH = VIEW_H - PAD_TOP - PAD_BOTTOM;

    const coords: SvgPoint[] = sampled.map((pt, i) => {
      const x = sampled.length === 1 ? VIEW_W / 2 : PAD_X + (i / (sampled.length - 1)) * plotW;
      const y = PAD_TOP + (1 - (pt.returnPct - paddedMin) / paddedSpan) * plotH;
      return { x, y };
    });

    const zeroY = PAD_TOP + (1 - (0 - paddedMin) / paddedSpan) * plotH;
    const linePath = buildMonotonePath(coords);
    const first = coords[0]!;
    const last = coords[coords.length - 1]!;
    const areaPath = `${linePath} L ${last.x.toFixed(2)} ${VIEW_H.toFixed(2)} L ${first.x.toFixed(2)} ${VIEW_H.toFixed(2)} Z`;

    return { linePath, areaPath, coords, zeroY };
  }, [sampled]);

  const handlePointerMove = (clientX: number) => {
    if (!containerRef.current || sampled.length === 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.min(sampled.length - 1, Math.max(0, Math.round(relX * (sampled.length - 1))));
    setHoverIdx(idx);
    const pt = sampled[idx]!;
    onScrub({
      date: pt.date,
      returnPct: pt.returnPct,
      eurValue: pt.eurValue,
      navValue: pt.navValue,
    });
  };

  const handleLeave = () => {
    setHoverIdx(null);
    onScrub(null);
  };

  const activeCoord = hoverIdx !== null ? geometry.coords[hoverIdx] : geometry.coords[geometry.coords.length - 1];

  return (
    <section className="chart-section">
      <div
        ref={containerRef}
        className="chart-canvas"
        onPointerMove={(e) => handlePointerMove(e.clientX)}
        onPointerDown={(e) => handlePointerMove(e.clientX)}
        onPointerLeave={handleLeave}
        onPointerCancel={handleLeave}
        role="img"
        aria-label={`Gráfico de rentabilidad ${range}`}
      >
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="none">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="68%" stopColor={strokeColor} stopOpacity="0.06" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
            </linearGradient>
          </defs>

          <line
            x1={PAD_X}
            x2={VIEW_W - PAD_X}
            y1={geometry.zeroY}
            y2={geometry.zeroY}
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1"
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />

          {geometry.areaPath && <path d={geometry.areaPath} fill={`url(#${gradId})`} />}

          {geometry.linePath && (
            <path
              d={geometry.linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {hoverIdx !== null && activeCoord && (
            <line
              x1={activeCoord.x}
              x2={activeCoord.x}
              y1={PAD_TOP - 4}
              y2={VIEW_H - 2}
              stroke="rgba(255,255,255,0.32)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          )}

          {activeCoord && (
            <>
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={hoverIdx !== null ? 6.5 : 4.5}
                fill={strokeColor}
                opacity="0.25"
              />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={hoverIdx !== null ? 3.4 : 2.6}
                fill={strokeColor}
                stroke="#000000"
                strokeWidth="1.2"
              />
            </>
          )}
        </svg>
      </div>

      <div className="range-selector" role="tablist" aria-label="Periodo del gráfico">
        {TIME_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={r === range}
            className={`range-btn${r === range ? " active" : ""}`}
            onClick={() => onRangeChange(r)}
          >
            {r}
          </button>
        ))}
      </div>
    </section>
  );
}
