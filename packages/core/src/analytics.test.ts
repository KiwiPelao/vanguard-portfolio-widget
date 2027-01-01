import { describe, expect, it } from "vitest";
import {
  alignSeriesLOCF,
  cloneDefaultConfig,
  computePortfolioAnalytics,
  computeRangeDelta,
  distributeSharesByWeights,
  resolveRangeStartIndex,
  type NavSeriesMap,
} from "./index.ts";

function makeSeries(map: Record<string, Array<[string, number]>>): NavSeriesMap {
  const out: NavSeriesMap = {};
  for (const [isin, pts] of Object.entries(map)) {
    out[isin] = {
      isin,
      source: "test",
      points: pts.map(([date, nav]) => ({ date, nav })),
    };
  }
  return out;
}

describe("alignSeriesLOCF", () => {
  it("carries forward last observation across mismatched market holidays", () => {
    const series = makeSeries({
      A: [
        ["2025-12-29", 100],
        ["2025-12-30", 102],
        // missing 2026-01-02 (holiday for market A)
        ["2026-01-05", 104],
      ],
      B: [
        ["2025-12-29", 200],
        // missing 2025-12-30 (holiday for market B)
        ["2026-01-02", 206],
        ["2026-01-05", 210],
      ],
    });

    const aligned = alignSeriesLOCF(series, ["A", "B"]);
    expect(aligned.dates).toEqual(["2025-12-29", "2025-12-30", "2026-01-02", "2026-01-05"]);
    expect(aligned.navsByIsin["A"]).toEqual([100, 102, 102, 104]);
    expect(aligned.navsByIsin["B"]).toEqual([200, 200, 206, 210]);
  });

  it("starts at the latest first observation date across funds", () => {
    const series = makeSeries({
      A: [
        ["2025-12-20", 90],
        ["2025-12-30", 100],
        ["2026-01-05", 105],
      ],
      B: [
        ["2025-12-30", 50],
        ["2026-01-05", 55],
      ],
    });

    const aligned = alignSeriesLOCF(series, ["A", "B"]);
    expect(aligned.dates).toEqual(["2025-12-30", "2026-01-05"]);
    expect(aligned.navsByIsin["A"]).toEqual([100, 105]);
    expect(aligned.navsByIsin["B"]).toEqual([50, 55]);
  });
});

describe("resolveRangeStartIndex", () => {
  it("anchors YTD on the last trading day of the previous calendar year", () => {
    const dates = [
      "2025-12-29",
      "2025-12-30",
      "2026-01-02",
      "2026-01-05",
      "2026-06-15",
      "2026-12-29",
    ];
    const idx = resolveRangeStartIndex(dates, "YTD");
    expect(dates[idx]).toBe("2025-12-30");
  });

  it("anchors 1M on the last trading day at or before 1 month earlier", () => {
    const dates = ["2026-11-27", "2026-11-30", "2026-12-10", "2026-12-29"];
    const idx = resolveRangeStartIndex(dates, "1M");
    expect(dates[idx]).toBe("2026-11-27");
  });
});

describe("computePortfolioAnalytics", () => {
  const baseSeries = makeSeries({
    IE00BFPM9V94: [
      ["2025-12-30", 100],
      ["2026-06-01", 110],
      ["2026-12-29", 120],
    ],
    IE00BFPM9L96: [
      ["2025-12-30", 100],
      ["2026-06-01", 105],
      ["2026-12-29", 110],
    ],
    IE00BFPM9J74: [
      ["2025-12-30", 100],
      ["2026-06-01", 100],
      ["2026-12-29", 100],
    ],
    IE00BFRTDD83: [
      ["2025-12-30", 100],
      ["2026-06-01", 100],
      ["2026-12-29", 100],
    ],
    IE00BFPM9P35: [
      ["2025-12-30", 100],
      ["2026-06-01", 100],
      ["2026-12-29", 100],
    ],
  });

  it("computes weighted model returns for default 44/27/11/10/8 portfolio", () => {
    const config = cloneDefaultConfig();
    const res = computePortfolioAnalytics(baseSeries, config, "YTD");

    // Step 1: 0.44 * 10% + 0.27 * 5% = 5.75% -> index 105.75
    // Step 2: 0.44 * (120/110 - 1) + 0.27 * (110/105 - 1) = 4.0% + 1.285714% = 5.285714%
    const step1 = 1 + 0.44 * 0.1 + 0.27 * 0.05;
    const step2 = step1 * (1 + 0.44 * (120 / 110 - 1) + 0.27 * (110 / 105 - 1));
    const expectedTotalPct = (step2 - 1) * 100;

    expect(res.hasRealPositions).toBe(false);
    expect(res.totalValueEur).toBeNull();
    expect(res.baseDate).toBe("2025-12-30");
    expect(res.lastNavDate).toBe("2026-12-29");
    expect(res.periodReturnPct).toBeCloseTo(expectedTotalPct, 4);
    expect(res.weightedOcf).toBeCloseTo(
      0.44 * 0.0006 + 0.27 * 0.0008 + 0.11 * 0.0016 + 0.10 * 0.0024 + 0.08 * 0.0012,
      6,
    );
    expect(res.funds[0]?.periodReturnPct).toBeCloseTo(20, 4);
    expect(res.funds[1]?.periodReturnPct).toBeCloseTo(10, 4);
  });

  it("computes real EUR values, gains vs contributed, and weight drift in hybrid mode", () => {
    const config = cloneDefaultConfig();
    config.contributions.totalContributedEur = 10000;
    // Buy 50 shares of US 500 (worth 6000) and 40 shares of Europe (worth 4400) -> total 10400
    config.funds[0]!.shares = 50;
    config.funds[1]!.shares = 40;

    const res = computePortfolioAnalytics(baseSeries, config, "YTD");
    expect(res.hasRealPositions).toBe(true);
    expect(res.totalValueEur).toBeCloseTo(10400, 2);
    expect(res.totalGainEur).toBeCloseTo(400, 2);
    expect(res.totalGainPct).toBeCloseTo(4.0, 4);
    expect(res.periodDeltaEur).toBeCloseTo(10400 - 9000, 2); // started at 50*100 + 40*100 = 9000
    expect(res.funds[0]?.realWeight).toBeCloseTo(6000 / 10400, 5);
    expect(res.funds[0]?.weightDriftPct).toBeCloseTo((6000 / 10400 - 0.44) * 100, 3);
  });

  it("hides funds with 0% weight and 0 shares and supports custom non-Vanguard assets", () => {
    const entry = {
      id: "pf-custom",
      name: "Familia ETF",
      currency: "EUR" as const,
      contributions: { totalContributedEur: 5000 },
      funds: [
        {
          id: "VWCE.DE",
          symbol: "VWCE.DE",
          isin: null,
          name: "Vanguard FTSE All-World UCITS ETF",
          shortName: "VWCE",
          category: "ETF",
          currency: "USD",
          ocf: null,
          targetWeight: 1,
          shares: 40,
        },
        {
          id: "IE00BFPM9P35",
          symbol: "0P00011HBN.F",
          isin: "IE00BFPM9P35",
          name: "Japón",
          shortName: "Japón",
          category: "MSCI Japan",
          currency: "EUR",
          ocf: 0.0012,
          targetWeight: 0,
          shares: 0,
        },
      ],
    };
    const series = makeSeries({
      "VWCE.DE": [
        ["2025-12-30", 100],
        ["2026-12-29", 115],
      ],
    });
    const res = computePortfolioAnalytics(series, entry, "YTD");
    expect(res.hiddenCount).toBe(1);
    expect(res.funds).toHaveLength(1);
    expect(res.funds[0]?.id).toBe("VWCE.DE");
    expect(res.funds[0]?.hasFactsheet).toBe(false);
    expect(res.weightedOcf).toBeNull();
    expect(res.weightedOcfPartial).toBe(false);
    expect(res.periodReturnPct).toBeCloseTo(15, 4);
    expect(res.totalValueEur).toBeCloseTo(4600, 2);
  });

  it("weights TER by realWeight when shares exist, flags partial TER, and sorts funds by weight descending", () => {
    const entry = {
      id: "pf-ter",
      name: "Mix",
      currency: "EUR" as const,
      contributions: { totalContributedEur: 10000 },
      funds: [
        {
          id: "LOW_W",
          symbol: "LOW_W",
          isin: null,
          name: "Fund High Cost",
          shortName: "HighCost",
          category: "Fondo",
          currency: "EUR",
          ocf: 0.01,
          targetWeight: 0.3,
          shares: 80, // 80 * 100 = 8000 (realWeight = 0.8)
        },
        {
          id: "HIGH_W",
          symbol: "HIGH_W",
          isin: null,
          name: "Fund Low Cost",
          shortName: "LowCost",
          category: "ETF",
          currency: "EUR",
          ocf: 0.001,
          targetWeight: 0.5,
          shares: 10, // 10 * 100 = 1000 (realWeight = 0.1)
        },
        {
          id: "NO_TER",
          symbol: "NO_TER",
          isin: null,
          name: "Missing TER",
          shortName: "MissingTER",
          category: "Fondo",
          currency: "EUR",
          ocf: null,
          targetWeight: 0.2,
          shares: 10, // 10 * 100 = 1000 (realWeight = 0.1)
        },
      ],
    };
    const series = makeSeries({
      LOW_W: [
        ["2025-12-30", 100],
        ["2026-12-29", 100],
      ],
      HIGH_W: [
        ["2025-12-30", 100],
        ["2026-12-29", 100],
      ],
      NO_TER: [
        ["2025-12-30", 100],
        ["2026-12-29", 100],
      ],
    });
    const res = computePortfolioAnalytics(series, entry, "YTD");
    // Sorted by targetWeight descending: HIGH_W (0.5), LOW_W (0.3), NO_TER (0.2)
    expect(res.funds.map((f) => f.id)).toEqual(["HIGH_W", "LOW_W", "NO_TER"]);
    // Weighted by realWeight over known weights (0.8 + 0.1 = 0.9)
    expect(res.weightedOcfPartial).toBe(true);
    expect(res.weightedOcf).toBeCloseTo((0.8 * 0.01 + 0.1 * 0.001) / 0.9, 6);

    // Zero TER (stock) is valid and removes partial flag
    entry.funds[2]!.ocf = 0;
    const full = computePortfolioAnalytics(series, entry, "YTD");
    expect(full.weightedOcfPartial).toBe(false);
    expect(full.weightedOcf).toBeCloseTo(0.8 * 0.01 + 0.1 * 0.001 + 0.1 * 0, 6);
  });

  it("skips holdings whose series is missing while loading", () => {
    const config = cloneDefaultConfig();
    const partialSeries: NavSeriesMap = {
      IE00BFPM9V94: baseSeries["IE00BFPM9V94"]!,
    };
    const res = computePortfolioAnalytics(partialSeries, config, "YTD");
    expect(res.funds).toHaveLength(1);
    expect(res.missingAssetIds).toHaveLength(4);
  });
});

describe("distributeSharesByWeights", () => {
  it("distributes total EUR capital across the 5 funds matching 44/27/11/10/8 weights", () => {
    const config = cloneDefaultConfig();
    const latestNavs: Record<string, number> = {
      IE00BFPM9V94: 500,
      IE00BFPM9L96: 250,
      IE00BFPM9J74: 200,
      IE00BFRTDD83: 400,
      IE00BFPM9P35: 320,
    };
    const distributed = distributeSharesByWeights(25000, config.funds, latestNavs);
    const values = distributed.map((f) => f.shares * latestNavs[f.isin]!);
    expect(values[0]).toBeCloseTo(11000, 2);
    expect(values[1]).toBeCloseTo(6750, 2);
    expect(values[2]).toBeCloseTo(2750, 2);
    expect(values[3]).toBeCloseTo(2500, 2);
    expect(values[4]).toBeCloseTo(2000, 2);
    const total = values.reduce((acc, v) => acc + v, 0);
    expect(total).toBeCloseTo(25000, 2);
  });

  it("zeros shares when total capital is 0", () => {
    const config = cloneDefaultConfig();
    config.funds[0]!.shares = 12;
    const res = distributeSharesByWeights(0, config.funds, { IE00BFPM9V94: 500 });
    expect(res.every((f) => f.shares === 0)).toBe(true);
  });
});

describe("computeRangeDelta", () => {
  it("computes positive relative return and EUR delta for model and real series", () => {
    const model = computeRangeDelta(
      { returnPct: 10, indexValue: 110, eurValue: null, navValue: null },
      { returnPct: 21, indexValue: 121, eurValue: null, navValue: null },
    );
    expect(model.returnPct).toBeCloseTo(10, 4);
    expect(model.eurDelta).toBeNull();
    expect(model.isPositive).toBe(true);

    const eur = computeRangeDelta(
      { returnPct: 0, eurValue: 20000, navValue: null },
      { returnPct: 12, eurValue: 22400, navValue: null },
    );
    expect(eur.returnPct).toBeCloseTo(12, 4);
    expect(eur.eurDelta).toBeCloseTo(2400, 2);
    expect(eur.isPositive).toBe(true);
  });

  it("computes negative relative return when dragging across a drawdown", () => {
    const fund = computeRangeDelta(
      { returnPct: 20, eurValue: 12000, navValue: 600 },
      { returnPct: 8, eurValue: 10800, navValue: 540 },
    );
    expect(fund.returnPct).toBeCloseTo(-10, 4);
    expect(fund.eurDelta).toBeCloseTo(-1200, 2);
    expect(fund.isPositive).toBe(false);
  });
});

