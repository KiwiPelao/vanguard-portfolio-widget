import {
  formatEurES,
  formatPercentES,
  formatWeightES,
  type DisplayMode,
  type FundAnalytics,
} from "@portfolio/core";
import { Sparkline } from "./Sparkline.tsx";

interface FundListProps {
  funds: readonly FundAnalytics[];
  mode: DisplayMode;
  hasRealPositions: boolean;
  selectedIsin: string | null;
  onSelectFund: (isin: string) => void;
}

export function FundList({
  funds,
  mode,
  hasRealPositions,
  selectedIsin,
  onSelectFund,
}: FundListProps) {
  const showEur = mode === "eur" && hasRealPositions;

  return (
    <div className="fund-list" role="list" aria-label="Fondos de la cartera">
      {funds.map((fund) => {
        const isSelected = selectedIsin === fund.isin;
        const isPos = fund.periodReturnPct > 0.0005;
        const isNeg = fund.periodReturnPct < -0.0005;
        const pillClass = isPos ? "pos" : isNeg ? "neg" : "flat";

        const rightTopValue =
          showEur && fund.valueEur !== null
            ? formatEurES(fund.valueEur, { decimals: 2 })
            : formatWeightES(fund.targetWeight, 1);

        const sub =
          showEur && fund.realWeight !== null
            ? `${formatWeightES(fund.realWeight, 1)} · ${fund.category}`
            : fund.category;

        return (
          <button
            key={fund.isin}
            type="button"
            role="listitem"
            className={`fund-row${isSelected ? " selected" : ""}`}
            onClick={() => onSelectFund(fund.isin)}
          >
            <div className="fund-info">
              <div className="fund-name">{fund.shortName}</div>
              <div className="fund-sub num">{sub}</div>
            </div>

            <Sparkline points={fund.sparkline} isPositive={!isNeg} />

            <div className="fund-quotes num">
              <div className="fund-nav">{rightTopValue}</div>
              <div className={`return-pill ${pillClass}`}>{formatPercentES(fund.periodReturnPct)}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
