import { useId, useMemo, useRef, useState } from "react";
import {
  TIME_RANGES,
  computeRangeDelta,
  downsamplePoints,
  formatShortDateES,
  type TimeRange,
} from "@portfolio/core";
import { buildMonotonePath, type SvgPoint } from "./chartMath.ts";
import type { ScrubSelection } from "./HeroHeader.tsx";

export interface ChartDatum {
  date: string;
  returnPct: number;
  indexValue?: number;
  eurValue: number | null;
  navValue: number | null;
}

interface AreaChartProps {
  points: readonly ChartDatum[];
  range: TimeRange;
  onRangeChange: (range: TimeRange) => void;
  onScrub: (selection: ScrubSelection | null) => void;
  isPositive: boolean;
}

const VIEW_W = 356;
const VIEW_H = 116;
const PAD_X = 6;
const PAD_TOP = 16;
const PAD_BOTTOM = 8;

export function AreaChart({ points, range, onRangeChange, onScrub, isPositive }: AreaChartProps) {
  const gradId = useId();
  const selGradId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [dragStartIdx, setDragStartIdx] = useState<number | null>(null);
  const [dragEndIdx, setDragEndIdx] = useState<number | null>(null);

  const sampled = useMemo(() => downsamplePoints(points, 120), [points]);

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

  const hasDragRange = dragStartIdx !== null && dragEndIdx !== null && dragStartIdx !== dragEndIdx;
  const loIdx = hasDragRange ? Math.min(dragStartIdx!, dragEndIdx!) : null;
  const hiIdx = hasDragRange ? Math.max(dragStartIdx!, dragEndIdx!) : null;

  const rangeSelection = useMemo(() => {
    if (loIdx === null || hiIdx === null || loIdx >= sampled.length || hiIdx >= sampled.length) {
      return null;
    }
    const startPt = sampled[loIdx]!;
    const endPt = sampled[hiIdx]!;
    const delta = computeRangeDelta(startPt, endPt);
    const sliceCoords = geometry.coords.slice(loIdx, hiIdx + 1);
    const linePath = buildMonotonePath(sliceCoords);
    const first = sliceCoords[0]!;
    const last = sliceCoords[sliceCoords.length - 1]!;
    const areaPath = `${linePath} L ${last.x.toFixed(2)} ${VIEW_H.toFixed(2)} L ${first.x.toFixed(2)} ${VIEW_H.toFixed(2)} Z`;
    const midXPct = Math.max(18, Math.min(82, (((first.x + last.x) / 2) / VIEW_W) * 100));
    return {
      startPt,
      endPt,
      delta,
      first,
      last,
      linePath,
      areaPath,
      midXPct,
    };
  }, [loIdx, hiIdx, sampled, geometry.coords]);

  const strokeColor = rangeSelection
    ? rangeSelection.delta.isPositive
      ? "#30D158"
      : "#FF453A"
    : isPositive
      ? "#30D158"
      : "#FF453A";

  const idxFromClientX = (clientX: number): number => {
    if (!containerRef.current || sampled.length === 0) return 0;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.min(sampled.length - 1, Math.max(0, Math.round(relX * (sampled.length - 1))));
  };

  const emitPoint = (idx: number) => {
    const pt = sampled[idx];
    if (!pt) return;
    onScrub({
      kind: "point",
      date: pt.date,
      returnPct: pt.returnPct,
      eurValue: pt.eurValue,
      navValue: pt.navValue,
    });
  };

  const emitRange = (a: number, b: number) => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const startPt = sampled[lo];
    const endPt = sampled[hi];
    if (!startPt || !endPt || lo === hi) {
      emitPoint(b);
      return;
    }
    const delta = computeRangeDelta(startPt, endPt);
    onScrub({
      kind: "range",
      startDate: startPt.date,
      endDate: endPt.date,
      returnPct: delta.returnPct,
      eurDelta: delta.eurDelta,
      startEur: startPt.eurValue,
      endEur: endPt.eurValue,
      isPositive: delta.isPositive,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sampled.length === 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    const idx = idxFromClientX(e.clientX);
    setDragStartIdx(idx);
    setDragEndIdx(idx);
    setHoverIdx(idx);
    emitPoint(idx);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sampled.length === 0) return;
    const idx = idxFromClientX(e.clientX);
    setHoverIdx(idx);
    if (dragStartIdx !== null) {
      setDragEndIdx(idx);
      emitRange(dragStartIdx, idx);
    } else {
      emitPoint(idx);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartIdx === null) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const idx = idxFromClientX(e.clientX);
    setDragStartIdx(null);
    setDragEndIdx(null);
    const rect = containerRef.current?.getBoundingClientRect();
    const inside =
      rect &&
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (inside) {
      setHoverIdx(idx);
      emitPoint(idx);
    } else {
      setHoverIdx(null);
      onScrub(null);
    }
  };

  const handleLeave = () => {
    if (dragStartIdx !== null) return;
    setHoverIdx(null);
    onScrub(null);
  };

  const handleCancel = () => {
    setDragStartIdx(null);
    setDragEndIdx(null);
    setHoverIdx(null);
    onScrub(null);
  };

  const activeCoord =
    hoverIdx !== null ? geometry.coords[hoverIdx] : geometry.coords[geometry.coords.length - 1];

  return (
    <section className="chart-section">
      <div
        ref={containerRef}
        className="chart-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handleLeave}
        onPointerCancel={handleCancel}
        role="img"
        aria-label={`Gráfico interactivo de rentabilidad ${range}. Pincha y arrastra para medir entre dos fechas.`}
      >
        {rangeSelection && (
          <div className="chart-range-pill num" style={{ left: `${rangeSelection.midXPct}%` }}>
            {formatShortDateES(rangeSelection.startPt.date)} → {formatShortDateES(rangeSelection.endPt.date)}
          </div>
        )}

        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="none">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="68%" stopColor={strokeColor} stopOpacity="0.06" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
            </linearGradient>
            <linearGradient id={selGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.04" />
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

          {rangeSelection ? (
            <>
              <rect
                x={rangeSelection.first.x}
                y={PAD_TOP - 2}
                width={Math.max(1, rangeSelection.last.x - rangeSelection.first.x)}
                height={VIEW_H - PAD_TOP}
                fill={strokeColor}
                opacity="0.08"
              />
              {geometry.linePath && (
                <path
                  d={geometry.linePath}
                  fill="none"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <path d={rangeSelection.areaPath} fill={`url(#${selGradId})`} />
              <path
                d={rangeSelection.linePath}
                fill="none"
                stroke={strokeColor}
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1={rangeSelection.first.x}
                x2={rangeSelection.first.x}
                y1={PAD_TOP - 2}
                y2={VIEW_H - 2}
                stroke="rgba(255,255,255,0.34)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1={rangeSelection.last.x}
                x2={rangeSelection.last.x}
                y1={PAD_TOP - 2}
                y2={VIEW_H - 2}
                stroke="rgba(255,255,255,0.34)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={rangeSelection.first.x} cy={rangeSelection.first.y} r="6" fill={strokeColor} opacity="0.25" />
              <circle cx={rangeSelection.first.x} cy={rangeSelection.first.y} r="3.2" fill={strokeColor} stroke="#000000" strokeWidth="1.2" />
              <circle cx={rangeSelection.last.x} cy={rangeSelection.last.y} r="6" fill={strokeColor} opacity="0.25" />
              <circle cx={rangeSelection.last.x} cy={rangeSelection.last.y} r="3.2" fill={strokeColor} stroke="#000000" strokeWidth="1.2" />
            </>
          ) : (
            <>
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
