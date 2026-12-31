import { describe, expect, it } from "vitest";
import {
  cloneDefaultConfig,
  mergeConfigConflict,
  normalizeWeights,
  validatePortfolioConfig,
} from "./index.ts";

describe("schema validation and helpers", () => {
  it("accepts the default portfolio config matching Fondos/portfolio.json", () => {
    const cfg = cloneDefaultConfig();
    const res = validatePortfolioConfig(cfg);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.weightSum).toBeCloseTo(1, 6);
  });

  it("rejects configs whose target weights do not sum to 100%", () => {
    const cfg = cloneDefaultConfig();
    cfg.funds[0]!.targetWeight = 0.5;
    const res = validatePortfolioConfig(cfg);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("100%"))).toBe(true);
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
    const local = cloneDefaultConfig();
    const remote = cloneDefaultConfig();
    local.updatedAt = "2026-12-30T10:00:00Z";
    remote.updatedAt = "2026-12-31T10:00:00Z";
    remote.portfolioName = "Cartera Remota";

    const merged = mergeConfigConflict(local, remote);
    expect(merged.winner).toBe("remote");
    expect(merged.config.portfolioName).toBe("Cartera Remota");
  });

  it("defaults to 'normal' windowMode for Alt+Tab compatibility and accepts all 3 modes", () => {
    const cfg = cloneDefaultConfig();
    expect(cfg.display.windowMode).toBe("normal");
    for (const mode of ["normal", "always_on_top", "desktop_pinned"] as const) {
      cfg.display.windowMode = mode;
      expect(validatePortfolioConfig(cfg).valid).toBe(true);
    }
  });
});
