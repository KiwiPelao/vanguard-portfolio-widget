import { formatEurES, formatShortDateES, formatWeightES, type FundAnalytics } from "@portfolio/core";

interface FundMetricsBarProps {
  fund: FundAnalytics;
  onOpenFactsheet: () => void;
}

export function FundMetricsBar({ fund, onOpenFactsheet }: FundMetricsBarProps) {
  const showDrift = fund.realWeight !== null && fund.weightDriftPct !== null;
  const isSignificantDrift = fund.weightDriftPct !== null && Math.abs(fund.weightDriftPct) >= 2.0;

  return (
    <div className="fund-metrics-bar">
      <div className="metrics-line num">
        <span>
          NAV <strong>{formatEurES(fund.latestNav, { decimals: 2 })}</strong>
        </span>
        <span className="sep">·</span>
        <span>{formatShortDateES(fund.lastNavDate)}</span>
        <span className="sep">·</span>
        <span>{fund.isin}</span>
        <span className="sep">·</span>
        <span>
          Peso{" "}
          {showDrift && fund.realWeight !== null ? (
            <strong className={isSignificantDrift ? "drift-pos" : "drift-ok"}>
              {formatWeightES(fund.realWeight, 1)}
            </strong>
          ) : (
            <strong>{formatWeightES(fund.targetWeight, 0)}</strong>
          )}
          {showDrift && ` (obj. ${formatWeightES(fund.targetWeight, 0)})`}
        </span>
        <span className="sep">·</span>
        <span>OCF {formatWeightES(fund.ocf, 2)}</span>
      </div>
      <button type="button" className="factsheet-trigger" onClick={onOpenFactsheet}>
        Ficha ›
      </button>
    </div>
  );
}
