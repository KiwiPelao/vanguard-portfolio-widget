import { describe, expect, it } from "vitest";
import {
  alignSeriesLOCF,
  cloneDefaultConfig,
  computePortfolioAnalytics,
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
});
