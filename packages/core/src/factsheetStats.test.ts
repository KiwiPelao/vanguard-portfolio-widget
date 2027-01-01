import { describe, expect, it } from "vitest";
import {
  ALL_PORTFOLIOS_ID,
  BENCHMARK_SERIES_KEY,
  buildPortfolioFactsheetView,
  computeAnnualReturnsFromSeries,
  computeHorizonMetrics,
  computePortfolioAnalytics,
  parseManualWeightsText,
  resolveEffectivePortfolio,
  resolveRangeStartIndex,
  type NavPoint,
  type PortfolioConfigV2,
} from "./index.ts";

function makeSyntheticSeries(startYear: number, years: number, dailyRate: number, osc = 0.004): NavPoint[] {
  const pts: NavPoint[] = [];
  let nav = 100;
  const start = new Date(Date.UTC(startYear, 0, 2));
  const totalDays = Math.round(years * 365);
  let i = 0;
  for (let d = 0; d <= totalDays; d++) {
    const dt = new Date(start.getTime() + d * 86400000);
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const wave = Math.sin(i * 0.4) * osc;
    if (i > 0) nav *= 1 + dailyRate + wave;
    pts.push({ date: dt.toISOString().slice(0, 10), nav: Number(nav.toFixed(4)) });
    i++;
  }
  return pts;
}

describe("factsheetStats & 5A & ALL_PORTFOLIOS weighting", () => {
  it("computes 1A/3A/5A/10A CAGR, vol, Sharpe (Rf=2%), Beta=1 vs self, and nulls when short", () => {
    const shortPts = makeSyntheticSeries(2024, 2, 0.0004);
    const shortMetrics = computeHorizonMetrics(shortPts, shortPts, 0.02);
    expect(shortMetrics[0]!.horizon).toBe("1A");
    expect(shortMetrics[0]!.annualizedReturnPct).not.toBeNull();
    expect(shortMetrics[0]!.volatilityPct).toBeGreaterThan(0);
    expect(shortMetrics[0]!.beta).toBeCloseTo(1.0, 2);
    expect(shortMetrics[0]!.sharpeRatio).not.toBeNull();
    expect(shortMetrics[1]!.annualizedReturnPct).toBeNull(); // 3A unavailable
    expect(shortMetrics[2]!.annualizedReturnPct).toBeNull(); // 5A unavailable
    expect(shortMetrics[3]!.annualizedReturnPct).toBeNull(); // 10A unavailable

    const longPts = makeSyntheticSeries(2016, 10.5, 0.0003);
    const longMetrics = computeHorizonMetrics(longPts, longPts, 0.02);
    for (const h of longMetrics) {
      expect(h.annualizedReturnPct).not.toBeNull();
      expect(h.volatilityPct).not.toBeNull();
      expect(h.beta).toBeCloseTo(1.0, 2);
    }
  });

  it("resolves 5A range start index accurately", () => {
    const pts = makeSyntheticSeries(2019, 7.2, 0.0002);
    const dates = pts.map((p) => p.date);
    const idx5 = resolveRangeStartIndex(dates, "5A");
    expect(dates[idx5]!.startsWith("2021-")).toBe(true);
  });

  it("computes calendar annual returns including negative years and backfills catalog", () => {
    const pts: NavPoint[] = [
      { date: "2023-12-29", nav: 100 },
      ...makeSyntheticSeries(2024, 0.99, 0.0005, 0.001).map((p) => ({ date: p.date, nav: p.nav })),
      { date: "2024-12-31", nav: 120 },
      ...makeSyntheticSeries(2025, 0.99, -0.0005, 0.001).map((p) => ({ date: p.date, nav: p.nav * 0.9 })),
      { date: "2025-12-31", nav: 108 },
    ];
    const bars = computeAnnualReturnsFromSeries(pts, [
      { year: 2022, period: "2022", fundPct: -12.5, benchmarkPct: -13 },
    ]);
    const y2022 = bars.find((b) => b.year === 2022);
    const y2024 = bars.find((b) => b.year === 2024);
    const y2025 = bars.find((b) => b.year === 2025);
    expect(y2022?.returnPct).toBeCloseTo(-12.5, 1);
    expect(y2024?.returnPct).toBeCloseTo(20.0, 1);
    expect(y2025?.returnPct).toBeCloseTo(-10.0, 1);
  });

  it("weights ALL_PORTFOLIOS by live EUR market value and preserves mixed-position daily return", () => {
    const cfg: PortfolioConfigV2 = {
      schemaVersion: 2,
      updatedAt: "2027-01-01T00:00:00Z",
      activePortfolioId: ALL_PORTFOLIOS_ID,
      display: {
        defaultMode: "percent",
        defaultRange: "YTD",
        backgroundOpacity: 1,
        windowMode: "normal",
        lockedPosition: false,
      },
      portfolios: [
        {
          id: "pf-a",
          name: "INDEXA",
          currency: "EUR",
          contributions: { totalContributedEur: 5000 },
          funds: [
            {
              id: "IE00BFPM9V94",
              symbol: "0P00011HBK.F",
              isin: "IE00BFPM9V94",
              name: "US 500",
              shortName: "US 500",
              category: "S&P 500",
              currency: "EUR",
              ocf: 0.0006,
              targetWeight: 1,
              shares: 80, // 80 * 100 = 8000 EUR
            },
          ],
        },
        {
          id: "pf-b",
          name: "BANKINTER",
          currency: "EUR",
          contributions: { totalContributedEur: 5000 },
          funds: [
            {
              id: "EXT_FUND",
              symbol: "EXT.F",
              isin: null,
              name: "External Fund",
              shortName: "External",
              category: "Fondo",
              currency: "EUR",
              ocf: 0.01,
              targetWeight: 1,
              shares: 20, // 20 * 100 = 2000 EUR -> 80/20 split despite 50/50 contributions!
            },
          ],
        },
      ],
    };
    const seriesMap = {
      IE00BFPM9V94: {
        isin: "IE00BFPM9V94",
        source: "yahoo",
        points: [
          { date: "2025-12-31", nav: 100 },
          { date: "2026-12-30", nav: 98 },
          { date: "2026-12-31", nav: 100 },
        ],
      },
      EXT_FUND: {
        isin: "EXT_FUND",
        source: "yahoo",
        points: [
          { date: "2025-12-31", nav: 100 },
          { date: "2026-12-30", nav: 100 },
          { date: "2026-12-31", nav: 100 },
        ],
      },
    };
    const eff = resolveEffectivePortfolio(cfg, ALL_PORTFOLIOS_ID, seriesMap);
    expect(eff.portfolioBreakdown?.[0]?.name).toBe("INDEXA");
    expect(eff.portfolioBreakdown?.[0]?.weightRatio).toBeCloseTo(0.8, 3);
    expect(eff.portfolioBreakdown?.[1]?.weightRatio).toBeCloseTo(0.2, 3);

    const summary = computePortfolioAnalytics(seriesMap, cfg, "YTD", ALL_PORTFOLIOS_ID);
    expect(summary.portfolioBreakdown?.length).toBe(2);
    expect(summary.funds[0]!.targetWeight).toBeCloseTo(0.8, 3);
  });

  it("merges Vanguard ES + FT EN sectors/holdings and calculates coveragePct", () => {
    const entry = {
      id: "pf-mix",
      name: "Mix",
      currency: "EUR" as const,
      contributions: { totalContributedEur: 0 },
      funds: [
        {
          id: "IE00BFPM9V94",
          symbol: "0P00011HBK.F",
          isin: "IE00BFPM9V94",
          name: "Vanguard US 500",
          shortName: "US 500",
          category: "S&P 500",
          currency: "EUR",
          ocf: 0.0006,
          targetWeight: 0.5,
          shares: 0,
        },
        {
          id: "EXT_FT",
          symbol: "EXT_FT.F",
          isin: null,
          name: "Global Growth",
          shortName: "Global Growth",
          category: "Fondo",
          currency: "EUR",
          ocf: 0.01,
          targetWeight: 0.5,
          shares: 0,
        },
      ],
    };
    const pts = makeSyntheticSeries(2024, 2, 0.0003);
    const seriesMap = {
      IE00BFPM9V94: { isin: "IE00BFPM9V94", source: "yahoo", points: pts },
      EXT_FT: { isin: "EXT_FT", source: "yahoo", points: pts },
      [BENCHMARK_SERIES_KEY]: { isin: BENCHMARK_SERIES_KEY, source: "yahoo", points: pts },
    };
    const ext = {
      EXT_FT: {
        top10TotalPct: 40,
        topHoldings: [{ name: "Apple Inc AAPL:NSQ", weightPct: 10 }],
        sectors: [{ name: "Technology", weightPct: 40 }],
        markets: [{ name: "United States", weightPct: 80 }],
      },
    };
    const pfSheet = buildPortfolioFactsheetView("Mix", entry, null, seriesMap, ext);
    expect(pfSheet.coveragePct).toBe(100);
    // Apple Inc. (8.2) + Apple Inc (10) merged = (8.2 + 10) * 0.5 = 9.1
    const apple = pfSheet.topHoldings.find((h) => h.name.toLowerCase().includes("apple"));
    expect(apple?.weightPct).toBeCloseTo(9.1, 1);
    const tech = pfSheet.sectors.find((s) => s.name === "Tecnologías de la información");
    expect(tech?.weightPct).toBeCloseTo(37.5, 1);
  });

  it("parses manual weight lines cleanly", () => {
    const parsed = parseManualWeightsText("Apple Inc.; 8,5%\nMicrosoft\t6.2\nNVIDIA Corp.  5,1%");
    expect(parsed).toEqual([
      { name: "Apple Inc.", weightPct: 8.5 },
      { name: "Microsoft", weightPct: 6.2 },
      { name: "NVIDIA Corp.", weightPct: 5.1 },
    ]);
  });
});
