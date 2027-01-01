import {
  formatEurES,
  formatFullDateES,
  formatPercentES,
  formatShortDateES,
  formatWeightES,
  type DisplayMode,
  type TimeRange,
} from "@portfolio/core";

export type ScrubSelection =
  | {
      kind: "point";
      date: string;
      returnPct: number;
      eurValue: number | null;
      navValue: number | null;
    }
  | {
      kind: "range";
      startDate: string;
      endDate: string;
      returnPct: number;
      eurDelta: number | null;
      startEur: number | null;
      endEur: number | null;
      isPositive: boolean;
    };

interface HeroHeaderProps {
  mode: DisplayMode;
  range: TimeRange;
  isFundSelected: boolean;
  hasRealPositions: boolean;
  lastNavDate: string;
  periodReturnPct: number;
  dailyReturnPct: number;
  totalValueEur: number | null;
  periodDeltaEur: number | null;
  totalGainEur: number | null;
  totalGainPct: number | null;
  fundCategory: string | null;
  fundWeightRatio: number | null;
  scrub: ScrubSelection | null;
}

const RANGE_LABELS: Record<TimeRange, string> = {
  "1S": "1 semana",
  "1M": "1 mes",
  "3M": "3 meses",
  YTD: "en el año",
  "1A": "1 año",
  "3A": "3 años",
  "5A": "5 años",
};

export function HeroHeader({
  mode,
  range,
  isFundSelected,
  hasRealPositions,
  lastNavDate,
  periodReturnPct,
  dailyReturnPct,
  totalValueEur,
  periodDeltaEur,
  totalGainEur,
  totalGainPct,
  fundCategory,
  fundWeightRatio,
  scrub,
}: HeroHeaderProps) {
  const showEurMode = mode === "eur" && hasRealPositions && totalValueEur !== null;
  const dailyClass = dailyReturnPct > 0.0005 ? "pos" : dailyReturnPct < -0.0005 ? "neg" : "";

  if (scrub && scrub.kind === "range") {
    const colorClass = scrub.isPositive ? "is-pos" : "is-neg";
    const inlineClass = scrub.isPositive ? "pos" : "neg";
    const showRangeEur = showEurMode && scrub.eurDelta !== null;

    return (
      <section className="hero-section">
        <div className="hero-value-row">
          <div className={`hero-primary num ${colorClass}`}>
            {showRangeEur && scrub.eurDelta !== null
              ? formatEurES(scrub.eurDelta, { withSign: true, decimals: 2 })
              : formatPercentES(scrub.returnPct)}
          </div>
        </div>
        <div className="hero-meta-row">
          <div className="hero-subline num">
            {showRangeEur ? (
              <>
                <span className={`hero-delta-inline ${inlineClass}`}>
                  {formatPercentES(scrub.returnPct)}
                </span>
                <span>
                  · {formatShortDateES(scrub.startDate)} → {formatShortDateES(scrub.endDate)}
                </span>
              </>
            ) : (
              <span>
                {formatFullDateES(scrub.startDate)} → {formatFullDateES(scrub.endDate)}
              </span>
            )}
          </div>
          {showRangeEur && scrub.endEur !== null ? (
            <div className="pill-1d num">
              <span>Final</span>
              <span style={{ color: "var(--text-primary)" }}>{formatEurES(scrub.endEur, { decimals: 0 })}</span>
            </div>
          ) : (
            <div className="pill-1d num">
              <span>Rango</span>
            </div>
          )}
        </div>
      </section>
    );
  }

  const activeReturn = scrub ? scrub.returnPct : periodReturnPct;
  const isPos = activeReturn > 0.0005;
  const isNeg = activeReturn < -0.0005;
  const colorClass = isPos ? "is-pos" : isNeg ? "is-neg" : "is-neutral";

  const displayPrimary = showEurMode
    ? formatEurES(scrub?.eurValue ?? totalValueEur, { decimals: 2 })
    : formatPercentES(activeReturn);

  const subline = (() => {
    if (scrub) {
      if (showEurMode) {
        return (
          <>
            <span className={`hero-delta-inline num ${isPos ? "pos" : isNeg ? "neg" : ""}`}>
              {formatPercentES(scrub.returnPct)}
            </span>
            <span>· {formatFullDateES(scrub.date)}</span>
          </>
        );
      }
      return <span>{formatFullDateES(scrub.date)}</span>;
    }

    if (showEurMode && periodDeltaEur !== null) {
      const dClass = periodDeltaEur >= 0 ? "pos" : "neg";
      const totalTitle =
        !isFundSelected && totalGainEur !== null && totalGainPct !== null
          ? `Total frente a aportado: ${formatEurES(totalGainEur, { withSign: true, decimals: 0 })} (${formatPercentES(totalGainPct)})`
          : undefined;
      return (
        <span title={totalTitle} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <span className={`hero-delta-inline num ${dClass}`}>
            {formatEurES(periodDeltaEur, { withSign: true, decimals: 0 })} ({formatPercentES(periodReturnPct)})
          </span>
          <span>{RANGE_LABELS[range]}</span>
        </span>
      );
    }

    if (isFundSelected && fundWeightRatio !== null) {
      return (
        <>
          <span className="num">Peso {formatWeightES(fundWeightRatio, 1)}</span>
          {fundCategory && <span>· {fundCategory}</span>}
        </>
      );
    }

    return <span>{RANGE_LABELS[range]} · {formatShortDateES(lastNavDate)}</span>;
  })();

  return (
    <section className="hero-section">
      <div className="hero-value-row">
        <div className={`hero-primary num ${showEurMode ? "is-neutral" : colorClass}`}>
          {displayPrimary}
        </div>
      </div>
      <div className="hero-meta-row">
        <div className="hero-subline">{subline}</div>
        <div className="pill-1d num" title={`Variación del último cierre oficial (${formatFullDateES(lastNavDate)})`}>
          <span>1D</span>
          <span className={`val ${dailyClass}`}>{formatPercentES(dailyReturnPct)}</span>
          {!scrub && <span style={{ color: "var(--text-tertiary)" }}>· {formatShortDateES(lastNavDate)}</span>}
        </div>
      </div>
    </section>
  );
}
