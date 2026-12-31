import { useMemo } from "react";
import { downsamplePoints, type FundSparklinePoint } from "@portfolio/core";
import { buildMonotonePath } from "./chartMath.ts";

interface SparklineProps {
  points: readonly FundSparklinePoint[];
  isPositive: boolean;
}

const W = 64;
const H = 26;
const PAD = 2.5;

export function Sparkline({ points, isPositive }: SparklineProps) {
  const stroke = isPositive ? "#30D158" : "#FF453A";

  const { linePath, zeroY } = useMemo(() => {
    const sampled = downsamplePoints(points, 32);
    if (sampled.length === 0) return { linePath: "", zeroY: H / 2 };

    const vals = sampled.map((p) => p.returnPct);
    const min = Math.min(0, ...vals);
    const max = Math.max(0, ...vals);
    const span = max - min < 0.05 ? 1 : max - min;

    const coords = sampled.map((pt, i) => ({
      x: sampled.length === 1 ? W / 2 : (i / (sampled.length - 1)) * W,
      y: PAD + (1 - (pt.returnPct - min) / span) * (H - PAD * 2),
    }));
    const zY = PAD + (1 - (0 - min) / span) * (H - PAD * 2);

    return { linePath: buildMonotonePath(coords), zeroY: zY };
  }, [points]);

  return (
    <div className="sparkline-wrap" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <line
          x1="0"
          x2={W}
          y1={zeroY}
          y2={zeroY}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="0.75"
          strokeDasharray="2 2"
        />
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </div>
  );
}
