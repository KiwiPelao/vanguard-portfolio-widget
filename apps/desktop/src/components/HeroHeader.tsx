import {
  formatEurES,
  formatFullDateES,
  formatPercentES,
  formatShortDateES,
  type DisplayMode,
  type TimeRange,
} from "@portfolio/core";

export interface ScrubState {
  date: string;
  returnPct: number;
  eurValue: number | null;
  navValue: number | null;
}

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
  fundLatestNav: number | null;
  fundCategory: string | null;
  scrub: ScrubState | null;
}

const RANGE_LABELS: Record<TimeRange, string> = {
  "1S": "1 semana",
  "1M": "1 mes",
  "3M": "3 meses",
  YTD: "en el año",
  "1A": "1 año",
  "3A": "3 años",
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
  fundLatestNav,
  fundCategory,
  scrub,
}: HeroHeaderProps) {
  const showEurMode = mode === "eur" && hasRealPositions && totalValueEur !== null;
  const activeReturn = scrub ? scrub.returnPct : periodReturnPct;
  const isPos = activeReturn > 0.0005;
  const isNeg = activeReturn < -0.0005;
  const colorClass = isPos ? "is-pos" : isNeg ? "is-neg" : "is-neutral";
  const dailyClass = dailyReturnPct > 0.0005 ? "pos" : dailyReturnPct < -0.0005 ? "neg" : "";

  const displayPrimary = (() => {
    if (showEurMode) {
      const eur = scrub?.eurValue ?? totalValueEur;
      return formatEurES(eur, { decimals: 2 });
    }
    if (isFundSelected && scrub?.navValue !== null && scrub?.navValue !== undefined) {
      return formatPercentES(activeReturn);
    }
    return formatPercentES(activeReturn);
  })();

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
      if (isFundSelected && scrub.navValue !== null) {
        return (
          <>
            <span className="num">{formatEurES(scrub.navValue, { decimals: 2 })}</span>
            <span>· {formatFullDateES(scrub.date)}</span>
          </>
        );
      }
      return <span>{formatFullDateES(scrub.date)}</span>;
    }

    if (showEurMode) {
      if (!isFundSelected && totalGainEur !== null && totalGainPct !== null) {
        const gClass = totalGainEur >= 0 ? "pos" : "neg";
        return (
          <>
            <span className={`hero-delta-inline num ${gClass}`}>
              {formatEurES(totalGainEur, { withSign: true, decimals: 0 })} ({formatPercentES(totalGainPct)})
            </span>
            <span>total</span>
          </>
        );
      }
      if (periodDeltaEur !== null) {
        const dClass = periodDeltaEur >= 0 ? "pos" : "neg";
        return (
          <>
            <span className={`hero-delta-inline num ${dClass}`}>
              {formatEurES(periodDeltaEur, { withSign: true, decimals: 0 })} ({formatPercentES(periodReturnPct)})
            </span>
            <span>{RANGE_LABELS[range]}</span>
          </>
        );
      }
    }

    if (isFundSelected && fundLatestNav !== null) {
      return (
        <>
          <span className="num">{formatEurES(fundLatestNav, { decimals: 2 })}</span>
          <span>· {fundCategory ?? RANGE_LABELS[range]}</span>
        </>
      );
    }

    return <span>{RANGE_LABELS[range]} · NAV {formatShortDateES(lastNavDate)}</span>;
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
