import { FUND_CATALOG } from "./funds.ts";

export type TimeRange = "1S" | "1M" | "3M" | "YTD" | "1A" | "3A";
export type DisplayMode = "percent" | "eur";
export type WindowMode = "normal" | "always_on_top" | "desktop_pinned";

export const TIME_RANGES: readonly TimeRange[] = ["1S", "1M", "3M", "YTD", "1A", "3A"];
export const DEFAULT_DRIVE_FOLDER_ID = "1KUNz_tJOzgFGZ9WaGw9mleyukMwCx789";

export interface DisplayConfig {
  defaultMode: DisplayMode;
  defaultRange: TimeRange;
  backgroundOpacity: number;
  windowMode: WindowMode;
  lockedPosition: boolean;
}

export interface ContributionsConfig {
  totalContributedEur: number;
}

export interface FundHoldingConfig {
  isin: string;
  targetWeight: number;
  shares: number;
}

export interface PortfolioConfigV1 {
  schemaVersion: 1;
  updatedAt: string;
  portfolioName: string;
  currency: "EUR";
  display: DisplayConfig;
  contributions: ContributionsConfig;
  funds: FundHoldingConfig[];
}

export const DEFAULT_PORTFOLIO_CONFIG: PortfolioConfigV1 = {
  schemaVersion: 1,
  updatedAt: "2026-12-31T14:51:00Z",
  portfolioName: "Mi Cartera",
  currency: "EUR",
  display: {
    defaultMode: "percent",
    defaultRange: "YTD",
    backgroundOpacity: 1.0,
    windowMode: "normal",
    lockedPosition: false,
  },
  contributions: {
    totalContributedEur: 0,
  },
  funds: FUND_CATALOG.map((fund) => ({
    isin: fund.isin,
    targetWeight: fund.defaultWeight,
    shares: 0,
  })),
};

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  weightSum: number;
  normalized?: PortfolioConfigV1;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function normalizeWeights(funds: FundHoldingConfig[]): FundHoldingConfig[] {
  const sum = funds.reduce((acc, f) => acc + Math.max(0, f.targetWeight), 0);
  if (sum <= 0) {
    const equal = 1 / funds.length;
    return funds.map((f) => ({ ...f, targetWeight: Number(equal.toFixed(6)) }));
  }
  return funds.map((f) => ({
    ...f,
    targetWeight: Number((Math.max(0, f.targetWeight) / sum).toFixed(6)),
  }));
}

export function validatePortfolioConfig(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return { valid: false, errors: ["La configuración debe ser un objeto JSON."], weightSum: 0 };
  }

  const raw = input as Partial<PortfolioConfigV1>;
  if (raw.schemaVersion !== 1) {
    errors.push("schemaVersion debe ser 1.");
  }
  if (typeof raw.updatedAt !== "string" || Number.isNaN(Date.parse(raw.updatedAt))) {
    errors.push("updatedAt debe ser una fecha ISO-8601 válida.");
  }
  if (typeof raw.portfolioName !== "string" || raw.portfolioName.trim().length === 0) {
    errors.push("portfolioName es obligatorio.");
  }
  if (raw.currency !== "EUR") {
    errors.push("currency debe ser 'EUR'.");
  }

  const display = raw.display;
  if (!display || typeof display !== "object") {
    errors.push("display es obligatorio.");
  } else {
    if (display.defaultMode !== "percent" && display.defaultMode !== "eur") {
      errors.push("display.defaultMode inválido.");
    }
    if (!TIME_RANGES.includes(display.defaultRange)) {
      errors.push("display.defaultRange inválido.");
    }
    if (!isFiniteNumber(display.backgroundOpacity) || display.backgroundOpacity < 0.65 || display.backgroundOpacity > 1.0) {
      errors.push("display.backgroundOpacity debe estar entre 0.65 y 1.0.");
    }
    if (
      display.windowMode !== "normal" &&
      display.windowMode !== "desktop_pinned" &&
      display.windowMode !== "always_on_top"
    ) {
      errors.push("display.windowMode inválido.");
    }
    if (typeof display.lockedPosition !== "boolean") {
      errors.push("display.lockedPosition debe ser booleano.");
    }
  }

  const contributions = raw.contributions;
  if (!contributions || !isFiniteNumber(contributions.totalContributedEur) || contributions.totalContributedEur < 0) {
    errors.push("contributions.totalContributedEur debe ser >= 0.");
  }

  let weightSum = 0;
  if (!Array.isArray(raw.funds) || raw.funds.length === 0) {
    errors.push("funds debe contener al menos un fondo.");
  } else {
    const isinPattern = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
    for (const f of raw.funds) {
      if (!f || typeof f !== "object") {
        errors.push("Entrada inválida en funds.");
        continue;
      }
      if (typeof f.isin !== "string" || !isinPattern.test(f.isin)) {
        errors.push(`ISIN inválido: ${String(f.isin)}.`);
      }
      if (!isFiniteNumber(f.targetWeight) || f.targetWeight < 0 || f.targetWeight > 1) {
        errors.push(`targetWeight fuera de rango [0, 1] para ${f.isin}.`);
      } else {
        weightSum += f.targetWeight;
      }
      if (!isFiniteNumber(f.shares) || f.shares < 0) {
        errors.push(`shares debe ser >= 0 para ${f.isin}.`);
      }
    }
    if (Math.abs(weightSum - 1) > 0.001) {
      errors.push(`La suma de pesos objetivo debe ser 100% (actual: ${(weightSum * 100).toFixed(2)}%).`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, weightSum };
  }

  return {
    valid: true,
    errors: [],
    weightSum,
    normalized: {
      schemaVersion: 1,
      updatedAt: raw.updatedAt!,
      portfolioName: raw.portfolioName!.trim().slice(0, 64),
      currency: "EUR",
      display: {
        defaultMode: raw.display!.defaultMode,
        defaultRange: raw.display!.defaultRange,
        backgroundOpacity: Number(raw.display!.backgroundOpacity.toFixed(2)),
        windowMode: raw.display!.windowMode,
        lockedPosition: raw.display!.lockedPosition,
      },
      contributions: {
        totalContributedEur: Number(raw.contributions!.totalContributedEur.toFixed(2)),
      },
      funds: raw.funds!.map((f) => ({
        isin: f.isin,
        targetWeight: Number(f.targetWeight.toFixed(6)),
        shares: Number(f.shares.toFixed(6)),
      })),
    },
  };
}

export function mergeConfigConflict(
  local: PortfolioConfigV1,
  remote: PortfolioConfigV1,
): { winner: "local" | "remote"; config: PortfolioConfigV1 } {
  const localTs = Date.parse(local.updatedAt);
  const remoteTs = Date.parse(remote.updatedAt);
  if (Number.isNaN(localTs) && !Number.isNaN(remoteTs)) {
    return { winner: "remote", config: remote };
  }
  if (!Number.isNaN(localTs) && Number.isNaN(remoteTs)) {
    return { winner: "local", config: local };
  }
  if (remoteTs > localTs) {
    return { winner: "remote", config: remote };
  }
  return { winner: "local", config: local };
}

export function cloneDefaultConfig(): PortfolioConfigV1 {
  return {
    ...DEFAULT_PORTFOLIO_CONFIG,
    display: { ...DEFAULT_PORTFOLIO_CONFIG.display },
    contributions: { ...DEFAULT_PORTFOLIO_CONFIG.contributions },
    funds: DEFAULT_PORTFOLIO_CONFIG.funds.map((f) => ({ ...f })),
  };
}
