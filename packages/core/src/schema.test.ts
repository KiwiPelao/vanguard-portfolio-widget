import { describe, expect, it } from "vitest";
import {
  ALL_PORTFOLIOS_ID,
  cloneDefaultConfig,
  cloneDefaultConfigV2,
  createPortfolioEntry,
  mergeConfigConflict,
  migrateConfigToV2,
  normalizeWeights,
  resolveEffectivePortfolio,
  sortHoldingsByWeight,
  validatePortfolioConfig,
  validatePortfolioConfigV2,
} from "./index.ts";

describe("schema validation and v2 helpers", () => {
  it("accepts the default legacy v1 config and migrates losslessly to v2", () => {
    const v1 = cloneDefaultConfig();
    v1.portfolioName = "Cartera Familia";
    v1.contributions.totalContributedEur = 25000;
    v1.funds[0]!.shares = 12.5;
    v1.display.defaultMode = "eur";

    const v1Check = validatePortfolioConfig(v1);
    expect(v1Check.valid).toBe(true);

    const v2Check = validatePortfolioConfigV2(v1);
    expect(v2Check.valid).toBe(true);
    expect(v2Check.migratedFromV1).toBe(true);
    expect(v2Check.normalized?.schemaVersion).toBe(2);
    expect(v2Check.normalized?.portfolios).toHaveLength(1);
    expect(v2Check.normalized?.portfolios[0]?.name).toBe("Cartera Familia");
    expect(v2Check.normalized?.portfolios[0]?.contributions.totalContributedEur).toBe(25000);
    expect(v2Check.normalized?.portfolios[0]?.funds[0]?.shares).toBe(12.5);
    expect(v2Check.normalized?.display.defaultMode).toBe("eur");
  });

  it("validates default v2 config and rejects portfolios whose weights do not sum to 100%", () => {
    const v2 = cloneDefaultConfigV2();
    expect(validatePortfolioConfigV2(v2).valid).toBe(true);

    v2.portfolios[0]!.funds[0]!.targetWeight = 0.6;
    const bad = validatePortfolioConfigV2(v2);
    expect(bad.valid).toBe(false);
    expect(bad.errors.some((e) => e.includes("100%"))).toBe(true);
  });

  it("normalizes arbitrary weights to sum to 1.0", () => {
    const norm = normalizeWeights([
      { isin: "IE00BFPM9V94", targetWeight: 50, shares: 0 },
      { isin: "IE00BFPM9L96", targetWeight: 50, shares: 0 },
    ]);
    expect(norm[0]!.targetWeight).toBeCloseTo(0.5, 5);
    expect(norm[1]!.targetWeight).toBeCloseTo(0.5, 5);
  });

  it("resolves Drive conflicts with last-write-wins on updatedAt", () => {
    const local = cloneDefaultConfigV2();
    const remote = cloneDefaultConfigV2();
    local.updatedAt = "2026-12-30T10:00:00Z";
    remote.updatedAt = "2026-12-31T10:00:00Z";
    remote.portfolios[0]!.name = "Cartera Remota";

    const merged = mergeConfigConflict(local, remote);
    expect(merged.winner).toBe("remote");
    expect(merged.config.portfolios[0]?.name).toBe("Cartera Remota");
  });

  it("consolidates multiple portfolios under ALL_PORTFOLIOS_ID", () => {
    const v2 = cloneDefaultConfigV2();
    v2.portfolios[0]!.contributions.totalContributedEur = 10000;
    v2.portfolios[0]!.funds[0]!.shares = 10;

    const second = createPortfolioEntry("ETFs", false, "pf-etf");
    second.contributions.totalContributedEur = 10000;
    second.funds = [
      {
        id: "IE00BFPM9V94",
        symbol: "0P00011HBK.F",
        isin: "IE00BFPM9V94",
        name: "US 500",
        shortName: "US 500",
        category: "S&P 500",
        currency: "EUR",
        ocf: 0.0006,
        targetWeight: 0.5,
        shares: 5,
      },
      {
        id: "VWCE.DE",
        symbol: "VWCE.DE",
        isin: null,
        name: "Vanguard FTSE All-World UCITS ETF",
        shortName: "VWCE",
        category: "ETF",
        currency: "EUR",
        ocf: 0.0022,
        targetWeight: 0.5,
        shares: 20,
      },
    ];
    v2.portfolios.push(second);

    const eff = resolveEffectivePortfolio(v2, ALL_PORTFOLIOS_ID);
    expect(eff.isConsolidated).toBe(true);
    expect(eff.entry.contributions.totalContributedEur).toBe(20000);
    const us500 = eff.entry.funds.find((f) => f.symbol === "0P00011HBK.F");
    const vwce = eff.entry.funds.find((f) => f.symbol === "VWCE.DE");
    expect(us500?.shares).toBeCloseTo(15, 5);
    expect(vwce?.shares).toBeCloseTo(20, 5);
    const sumW = eff.entry.funds.reduce((acc, f) => acc + f.targetWeight, 0);
    expect(sumW).toBeCloseTo(1, 4);
  });

  it("defaults to 'normal' windowMode and repairs legacy desktop_pinned seed", () => {
    const legacy = cloneDefaultConfig();
    legacy.updatedAt = "2026-12-31T14:51:00Z";
    legacy.display.windowMode = "desktop_pinned";
    const migrated = migrateConfigToV2(legacy);
    expect(migrated.display.windowMode).toBe("normal");
    for (const mode of ["normal", "always_on_top", "desktop_pinned"] as const) {
      migrated.display.windowMode = mode;
      expect(validatePortfolioConfigV2(migrated).valid).toBe(true);
    }
  });

  it("sorts holdings descending by targetWeight, shares, and shortName", () => {
    const v2 = cloneDefaultConfigV2();
    const sorted = sortHoldingsByWeight([
      { ...v2.portfolios[0]!.funds[4]!, targetWeight: 0.08, shortName: "Japón", shares: 2 },
      { ...v2.portfolios[0]!.funds[0]!, targetWeight: 0.44, shortName: "US 500", shares: 1 },
      { ...v2.portfolios[0]!.funds[2]!, targetWeight: 0.08, shortName: "Emergentes", shares: 5 },
    ]);
    expect(sorted.map((f) => f.shortName)).toEqual(["US 500", "Emergentes", "Japón"]);
  });
});
