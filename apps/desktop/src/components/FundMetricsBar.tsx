import {
  formatEurES,
  formatShortDateES,
  formatWeightES,
  type DisplayMode,
  type FundAnalytics,
} from "@portfolio/core";

interface FundMetricsBarProps {
  fund: FundAnalytics;
  mode: DisplayMode;
  hasRealPositions: boolean;
  onOpenFactsheet: () => void;
}

export function FundMetricsBar({
  fund,
  mode,
  hasRealPositions,
  onOpenFactsheet,
}: FundMetricsBarProps) {
  const showEur = mode === "eur" && hasRealPositions && fund.valueEur !== null;
  const showDrift = showEur && fund.realWeight !== null && fund.weightDriftPct !== null;
  const isSignificantDrift = fund.weightDriftPct !== null && Math.abs(fund.weightDriftPct) >= 2.0;

  return (
    <div className="fund-metrics-bar">
      <div className="metrics-line num">
        {showEur && fund.valueEur !== null ? (
          <span>
            Posición <strong>{formatEurES(fund.valueEur, { decimals: 2 })}</strong>
          </span>
        ) : (
          <span>
            Peso <strong>{formatWeightES(fund.targetWeight, 1)}</strong>
          </span>
        )}
        <span className="sep">·</span>
        <span>{formatShortDateES(fund.lastNavDate)}</span>
        <span className="sep">·</span>
        <span>{fund.isin ?? fund.symbol}</span>
        {fund.currency && fund.currency.toUpperCase() !== "EUR" && (
          <>
            <span className="sep">·</span>
            <span>{fund.currency} → EUR</span>
          </>
        )}
        {showDrift && fund.realWeight !== null && (
          <>
            <span className="sep">·</span>
            <span>
              Peso{" "}
              <strong className={isSignificantDrift ? "drift-pos" : "drift-ok"}>
                {formatWeightES(fund.realWeight, 1)}
              </strong>
              {` (obj. ${formatWeightES(fund.targetWeight, 0)})`}
            </span>
          </>
        )}
        {fund.ocf !== null && (
          <>
            <span className="sep">·</span>
            <span>OCF {formatWeightES(fund.ocf, 2)}</span>
          </>
        )}
      </div>
      {fund.hasFactsheet && (
        <button type="button" className="factsheet-trigger" onClick={onOpenFactsheet}>
          Ficha ›
        </button>
      )}
    </div>
  );
}
