import { FUND_CATALOG, getFundByIsin, type NameWeight } from "./funds.ts";

export type TimeRange = "1S" | "1M" | "3M" | "YTD" | "1A" | "3A" | "5A";
export type DisplayMode = "percent" | "eur";
export type WindowMode = "normal" | "always_on_top" | "desktop_pinned";

export const TIME_RANGES: readonly TimeRange[] = ["1S", "1M", "3M", "YTD", "1A", "3A", "5A"];
export const ALL_PORTFOLIOS_ID = "__ALL__";
export const DEFAULT_PORTFOLIO_ID = "vanguard-default";
export const BENCHMARK_SERIES_KEY = "__BENCH_MSCI_WORLD__";
export const DEFAULT_RISK_FREE_RATE = 0.02;

export interface CustomFactsheetOverride {
  asOfDate?: string | null;
  top10TotalPct?: number | null;
  topHoldings: NameWeight[];
  sectors: NameWeight[];
  markets: NameWeight[];
  pe?: number | null;
  dividendYield?: number | null;
  sri?: number | null;
  source?: "manual" | "ft" | "catalog";
}

export interface PortfolioWeightShare {
  id: string;
  name: string;
  weightRatio: number;
  valueEur: number | null;
}

export type SeriesPriceLookup = Readonly<
  Record<string, { points: readonly { date: string; nav: number }[] }>
>;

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

/** Legacy v1 holding kept for transparent migration from portfolio.json v1. */
export interface FundHoldingConfig {
  isin: string;
  targetWeight: number;
  shares: number;
}

/** Legacy v1 config kept for transparent migration from portfolio.json v1. */
export interface PortfolioConfigV1 {
  schemaVersion: 1;
  updatedAt: string;
  portfolioName: string;
  currency: "EUR";
  display: DisplayConfig;
  contributions: ContributionsConfig;
  funds: FundHoldingConfig[];
}

export interface AssetHoldingConfig {
  id: string;
  symbol: string;
  isin?: string | null;
  ftSymbol?: string | null;
  name: string;
  shortName: string;
  category: string;
  currency: string;
  ocf?: number | null;
  targetWeight: number;
  shares: number;
  customFactsheet?: CustomFactsheetOverride | null;
}

export interface PortfolioEntry {
  id: string;
  name: string;
  currency: "EUR";
  contributions: ContributionsConfig;
  funds: AssetHoldingConfig[];
}

export interface PortfolioConfigV2 {
  schemaVersion: 2;
  updatedAt: string;
  activePortfolioId: string;
  display: DisplayConfig;
  portfolios: PortfolioEntry[];
}

export interface EffectivePortfolio {
  id: string;
  name: string;
  isConsolidated: boolean;
  portfolioCount: number;
  portfolioBreakdown?: PortfolioWeightShare[];
  entry: PortfolioEntry;
}

export function buildDefaultVanguardHoldings(): AssetHoldingConfig[] {
  return FUND_CATALOG.map((fund) => ({
    id: fund.isin,
    symbol: fund.yahooSymbol,
    isin: fund.isin,
    ftSymbol: fund.ftSymbol,
    name: fund.fullName,
    shortName: fund.shortName,
    category: fund.category,
    currency: "EUR",
    ocf: fund.factsheet.ocf,
    targetWeight: fund.defaultWeight,
    shares: 0,
  }));
}

export function createPortfolioEntry(
  name: string,
  withVanguardTemplate = true,
  customId?: string,
): PortfolioEntry {
  const safeName = name.trim().slice(0, 64) || "Nueva Cartera";
  const id =
    customId?.trim() ||
    `pf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: safeName,
    currency: "EUR",
    contributions: { totalContributedEur: 0 },
    funds: withVanguardTemplate ? buildDefaultVanguardHoldings() : [],
  };
}

export const DEFAULT_DISPLAY_CONFIG: DisplayConfig = {
  defaultMode: "percent",
  defaultRange: "YTD",
  backgroundOpacity: 1.0,
  windowMode: "normal",
  lockedPosition: false,
};

export const DEFAULT_PORTFOLIO_CONFIG_V2: PortfolioConfigV2 = {
  schemaVersion: 2,
  updatedAt: "2026-12-31T17:00:00Z",
  activePortfolioId: DEFAULT_PORTFOLIO_ID,
  display: { ...DEFAULT_DISPLAY_CONFIG },
  portfolios: [
    {
      id: DEFAULT_PORTFOLIO_ID,
      name: "Mi Cartera",
      currency: "EUR",
      contributions: { totalContributedEur: 0 },
      funds: buildDefaultVanguardHoldings(),
    },
  ],
};

/** Legacy default kept for tests/reference compatibility. */
export const DEFAULT_PORTFOLIO_CONFIG: PortfolioConfigV1 = {
  schemaVersion: 1,
  updatedAt: "2026-12-31T14:51:00Z",
  portfolioName: "Mi Cartera",
  currency: "EUR",
  display: { ...DEFAULT_DISPLAY_CONFIG },
  contributions: { totalContributedEur: 0 },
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

export interface ValidationResultV2 {
  valid: boolean;
  errors: string[];
  migratedFromV1: boolean;
  normalized?: PortfolioConfigV2;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function sanitizeDisplay(raw: Partial<DisplayConfig> | undefined): DisplayConfig {
  const defaultMode: DisplayMode = raw?.defaultMode === "eur" ? "eur" : "percent";
  const defaultRange: TimeRange =
    raw?.defaultRange && TIME_RANGES.includes(raw.defaultRange) ? raw.defaultRange : "YTD";
  const rawOpacity = raw?.backgroundOpacity;
  const backgroundOpacity =
    isFiniteNumber(rawOpacity) && rawOpacity >= 0.65 && rawOpacity <= 1.0
      ? Number(rawOpacity.toFixed(2))
      : 1.0;
  const windowMode: WindowMode =
    raw?.windowMode === "always_on_top" ||
    raw?.windowMode === "desktop_pinned" ||
    raw?.windowMode === "normal"
      ? raw.windowMode
      : "normal";
  const lockedPosition = typeof raw?.lockedPosition === "boolean" ? raw.lockedPosition : false;
  return { defaultMode, defaultRange, backgroundOpacity, windowMode, lockedPosition };
}

export function normalizeWeights<T extends { targetWeight: number }>(funds: T[]): T[] {
  if (funds.length === 0) return [];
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

function convertLegacyHolding(h: FundHoldingConfig): AssetHoldingConfig {
  const def = getFundByIsin(h.isin);
  return {
    id: h.isin,
    symbol: def?.yahooSymbol ?? h.isin,
    isin: h.isin,
    ftSymbol: def?.ftSymbol ?? `${h.isin}:EUR`,
    name: def?.fullName ?? h.isin,
    shortName: def?.shortName ?? h.isin,
    category: def?.category ?? "Fondo Indexado",
    currency: "EUR",
    ocf: def?.factsheet.ocf ?? null,
    targetWeight: h.targetWeight,
    shares: h.shares,
  };
}

export function cloneDefaultConfigV2(): PortfolioConfigV2 {
  return {
    schemaVersion: 2,
    updatedAt: DEFAULT_PORTFOLIO_CONFIG_V2.updatedAt,
    activePortfolioId: DEFAULT_PORTFOLIO_CONFIG_V2.activePortfolioId,
    display: { ...DEFAULT_DISPLAY_CONFIG },
    portfolios: [
      {
        id: DEFAULT_PORTFOLIO_ID,
        name: "Mi Cartera",
        currency: "EUR",
        contributions: { totalContributedEur: 0 },
        funds: buildDefaultVanguardHoldings(),
      },
    ],
  };
}

export function cloneDefaultConfig(): PortfolioConfigV1 {
  return {
    ...DEFAULT_PORTFOLIO_CONFIG,
    display: { ...DEFAULT_PORTFOLIO_CONFIG.display },
    contributions: { ...DEFAULT_PORTFOLIO_CONFIG.contributions },
    funds: DEFAULT_PORTFOLIO_CONFIG.funds.map((f) => ({ ...f })),
  };
}

function sanitizeWeightList(raw: unknown): NameWeight[] {
  if (!Array.isArray(raw)) return [];
  const out: NameWeight[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Partial<NameWeight>;
    const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 80) : "";
    const w = obj.weightPct;
    if (name && isFiniteNumber(w) && w > 0 && w <= 100) {
      out.push({ name, weightPct: Number(w.toFixed(2)) });
    }
  }
  return out.slice(0, 15);
}

export function sanitizeCustomFactsheet(raw: unknown): CustomFactsheetOverride | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<CustomFactsheetOverride>;
  const topHoldings = sanitizeWeightList(obj.topHoldings);
  const sectors = sanitizeWeightList(obj.sectors);
  const markets = sanitizeWeightList(obj.markets);
  if (topHoldings.length === 0 && sectors.length === 0 && markets.length === 0) {
    return null;
  }
  return {
    asOfDate:
      typeof obj.asOfDate === "string" && obj.asOfDate.trim()
        ? obj.asOfDate.trim().slice(0, 20)
        : null,
    top10TotalPct:
      isFiniteNumber(obj.top10TotalPct) && obj.top10TotalPct >= 0 && obj.top10TotalPct <= 100
        ? Number(obj.top10TotalPct.toFixed(1))
        : null,
    topHoldings,
    sectors,
    markets,
    pe: isFiniteNumber(obj.pe) && obj.pe > 0 && obj.pe < 500 ? Number(obj.pe.toFixed(1)) : null,
    dividendYield:
      isFiniteNumber(obj.dividendYield) && obj.dividendYield >= 0 && obj.dividendYield <= 50
        ? Number(obj.dividendYield.toFixed(2))
        : null,
    sri:
      isFiniteNumber(obj.sri) && obj.sri >= 1 && obj.sri <= 7 ? Math.round(obj.sri) : null,
    source:
      obj.source === "ft" || obj.source === "catalog" || obj.source === "manual"
        ? obj.source
        : "manual",
  };
}

function getLatestNavFromLookup(
  seriesMap: SeriesPriceLookup | undefined,
  holding: Pick<AssetHoldingConfig, "id" | "symbol" | "isin">,
): number {
  if (!seriesMap) return 0;
  const s =
    seriesMap[holding.id] ??
    seriesMap[holding.symbol] ??
    seriesMap[holding.symbol.toUpperCase()] ??
    (holding.isin ? seriesMap[holding.isin] : undefined);
  if (!s || s.points.length === 0) return 0;
  for (let i = s.points.length - 1; i >= 0; i--) {
    const v = s.points[i]!.nav;
    if (Number.isFinite(v) && v > 0) return v;
  }
  return 0;
}

export function migrateConfigToV2(input: unknown): PortfolioConfigV2 {
  if (!input || typeof input !== "object") {
    return cloneDefaultConfigV2();
  }
  const obj = input as Record<string, unknown>;
  const version = obj["schemaVersion"];

  if (version === 2 && Array.isArray(obj["portfolios"])) {
    const validated = validatePortfolioConfigV2(obj);
    if (validated.valid && validated.normalized) {
      return validated.normalized;
    }
    const rawPortfolios = obj["portfolios"] as Array<Partial<PortfolioEntry>>;
    const cleanedPortfolios: PortfolioEntry[] = rawPortfolios
      .filter((p) => p && typeof p === "object" && Array.isArray(p.funds) && p.funds.length > 0)
      .map((p, idx) => ({
        id: typeof p.id === "string" && p.id.trim() ? p.id.trim().slice(0, 64) : `pf-${idx + 1}`,
        name:
          typeof p.name === "string" && p.name.trim()
            ? p.name.trim().slice(0, 64)
            : `Cartera ${idx + 1}`,
        currency: "EUR" as const,
        contributions: {
          totalContributedEur:
            p.contributions && isFiniteNumber(p.contributions.totalContributedEur) && p.contributions.totalContributedEur >= 0
              ? Number(p.contributions.totalContributedEur.toFixed(2))
              : 0,
        },
        funds: (p.funds as Partial<AssetHoldingConfig>[])
          .filter((f) => f && typeof f === "object" && typeof f.symbol === "string" && f.symbol.trim().length > 0)
          .map((f) => {
            const symbol = f.symbol!.trim().toUpperCase();
            const isin = typeof f.isin === "string" && f.isin.trim() ? f.isin.trim().toUpperCase() : null;
            const def = isin ? getFundByIsin(isin) : undefined;
            const id = typeof f.id === "string" && f.id.trim() ? f.id.trim() : isin ?? symbol;
            const customFactsheet = sanitizeCustomFactsheet(f.customFactsheet);
            return {
              id,
              symbol,
              isin: isin ?? def?.isin ?? null,
              ftSymbol: typeof f.ftSymbol === "string" ? f.ftSymbol : def?.ftSymbol ?? null,
              name: typeof f.name === "string" && f.name.trim() ? f.name.trim().slice(0, 140) : def?.fullName ?? symbol,
              shortName:
                typeof f.shortName === "string" && f.shortName.trim()
                  ? f.shortName.trim().slice(0, 48)
                  : def?.shortName ?? symbol,
              category:
                typeof f.category === "string" && f.category.trim()
                  ? f.category.trim().slice(0, 48)
                  : def?.category ?? "Activo",
              currency:
                typeof f.currency === "string" && f.currency.trim()
                  ? f.currency.trim().slice(0, 4)
                  : "EUR",
              ocf: isFiniteNumber(f.ocf) && f.ocf >= 0 && f.ocf <= 0.2 ? f.ocf : def?.factsheet.ocf ?? null,
              targetWeight: isFiniteNumber(f.targetWeight) && f.targetWeight >= 0 ? f.targetWeight : 0,
              shares: isFiniteNumber(f.shares) && f.shares >= 0 ? f.shares : 0,
              ...(customFactsheet ? { customFactsheet } : {}),
            };
          }),
      }))
      .filter((p) => p.funds.length > 0);

    if (cleanedPortfolios.length === 0) {
      return cloneDefaultConfigV2();
    }

    const activeRaw = typeof obj["activePortfolioId"] === "string" ? obj["activePortfolioId"] : "";
    const activePortfolioId =
      activeRaw === ALL_PORTFOLIOS_ID || cleanedPortfolios.some((p) => p.id === activeRaw)
        ? activeRaw
        : cleanedPortfolios[0]!.id;

    return {
      schemaVersion: 2,
      updatedAt:
        typeof obj["updatedAt"] === "string" && !Number.isNaN(Date.parse(obj["updatedAt"]))
          ? obj["updatedAt"]
          : new Date().toISOString(),
      activePortfolioId,
      display: sanitizeDisplay(obj["display"] as Partial<DisplayConfig> | undefined),
      portfolios: cleanedPortfolios,
    };
  }

  // Legacy v1 -> v2 migration
  if (version === 1 || Array.isArray(obj["funds"])) {
    const v1 = obj as Partial<PortfolioConfigV1>;
    const legacyFunds = Array.isArray(v1.funds)
      ? v1.funds.filter(
          (f): f is FundHoldingConfig =>
            Boolean(f) && typeof f.isin === "string" && f.isin.trim().length > 0,
        )
      : [];
    const display = sanitizeDisplay(v1.display);
    // Preserve v1.0 -> v1.1 default window mode upgrade
    if (v1.updatedAt === "2026-12-31T14:51:00Z" && display.windowMode === "desktop_pinned") {
      display.windowMode = "normal";
    }
    const migratedFunds =
      legacyFunds.length > 0 ? legacyFunds.map(convertLegacyHolding) : buildDefaultVanguardHoldings();
    const contributed =
      v1.contributions && isFiniteNumber(v1.contributions.totalContributedEur) && v1.contributions.totalContributedEur >= 0
        ? Number(v1.contributions.totalContributedEur.toFixed(2))
        : 0;
    return {
      schemaVersion: 2,
      updatedAt:
        typeof v1.updatedAt === "string" && !Number.isNaN(Date.parse(v1.updatedAt))
          ? v1.updatedAt
          : new Date().toISOString(),
      activePortfolioId: DEFAULT_PORTFOLIO_ID,
      display,
      portfolios: [
        {
          id: DEFAULT_PORTFOLIO_ID,
          name:
            typeof v1.portfolioName === "string" && v1.portfolioName.trim()
              ? v1.portfolioName.trim().slice(0, 64)
              : "Mi Cartera",
          currency: "EUR",
          contributions: { totalContributedEur: contributed },
          funds: migratedFunds.map((f) => ({
            ...f,
            targetWeight: Number(Math.max(0, f.targetWeight).toFixed(6)),
            shares: Number(Math.max(0, f.shares).toFixed(6)),
          })),
        },
      ],
    };
  }

  return cloneDefaultConfigV2();
}

export function validatePortfolioConfigV2(input: unknown): ValidationResultV2 {
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return {
      valid: false,
      errors: ["La configuración debe ser un objeto JSON."],
      migratedFromV1: false,
    };
  }

  const obj = input as Record<string, unknown>;
  if (obj["schemaVersion"] === 1) {
    const legacyCheck = validatePortfolioConfig(obj);
    if (!legacyCheck.valid) {
      return {
        valid: false,
        errors: legacyCheck.errors,
        migratedFromV1: true,
      };
    }
    return {
      valid: true,
      errors: [],
      migratedFromV1: true,
      normalized: migrateConfigToV2(legacyCheck.normalized),
    };
  }

  const raw = obj as Partial<PortfolioConfigV2>;
  if (raw.schemaVersion !== 2) {
    errors.push("schemaVersion debe ser 1 o 2.");
  }
  if (typeof raw.updatedAt !== "string" || Number.isNaN(Date.parse(raw.updatedAt))) {
    errors.push("updatedAt debe ser una fecha ISO-8601 válida.");
  }
  if (typeof raw.activePortfolioId !== "string" || raw.activePortfolioId.trim().length === 0) {
    errors.push("activePortfolioId es obligatorio.");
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
    if (
      !isFiniteNumber(display.backgroundOpacity) ||
      display.backgroundOpacity < 0.65 ||
      display.backgroundOpacity > 1.0
    ) {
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

  const seenPortfolioIds = new Set<string>();
  const normalizedPortfolios: PortfolioEntry[] = [];

  if (!Array.isArray(raw.portfolios) || raw.portfolios.length === 0) {
    errors.push("portfolios debe contener al menos una cartera.");
  } else {
    for (const p of raw.portfolios) {
      if (!p || typeof p !== "object") {
        errors.push("Entrada inválida en portfolios.");
        continue;
      }
      const pid = typeof p.id === "string" ? p.id.trim() : "";
      if (!pid) {
        errors.push("Cada cartera necesita un id.");
      } else if (seenPortfolioIds.has(pid)) {
        errors.push(`ID de cartera duplicado: ${pid}.`);
      } else {
        seenPortfolioIds.add(pid);
      }
      const pname = typeof p.name === "string" ? p.name.trim() : "";
      if (!pname) {
        errors.push(`La cartera '${pid}' necesita un nombre.`);
      }
      if (p.currency !== "EUR") {
        errors.push(`La moneda de '${pname || pid}' debe ser 'EUR'.`);
      }
      const totalContributedEur = p.contributions?.totalContributedEur;
      if (!isFiniteNumber(totalContributedEur) || totalContributedEur < 0) {
        errors.push(`contributions.totalContributedEur debe ser >= 0 en '${pname || pid}'.`);
      }

      if (!Array.isArray(p.funds) || p.funds.length === 0) {
        errors.push(`La cartera '${pname || pid}' debe contener al menos un activo.`);
        continue;
      }

      let weightSum = 0;
      const seenAssetIds = new Set<string>();
      const normFunds: AssetHoldingConfig[] = [];
      for (const f of p.funds) {
        if (!f || typeof f !== "object") {
          errors.push(`Activo inválido en '${pname || pid}'.`);
          continue;
        }
        const aid = typeof f.id === "string" ? f.id.trim() : "";
        const symbol = typeof f.symbol === "string" ? f.symbol.trim().toUpperCase() : "";
        if (!aid || !symbol) {
          errors.push(`Cada activo en '${pname || pid}' necesita id y symbol.`);
          continue;
        }
        if (seenAssetIds.has(aid)) {
          errors.push(`Activo duplicado '${aid}' en '${pname || pid}'.`);
        } else {
          seenAssetIds.add(aid);
        }
        if (!isFiniteNumber(f.targetWeight) || f.targetWeight < 0 || f.targetWeight > 1) {
          errors.push(`targetWeight fuera de rango [0, 1] para ${aid}.`);
        } else {
          weightSum += f.targetWeight;
        }
        if (!isFiniteNumber(f.shares) || f.shares < 0) {
          errors.push(`shares debe ser >= 0 para ${aid}.`);
        }
        const customFactsheet = sanitizeCustomFactsheet(f.customFactsheet);
        normFunds.push({
          id: aid,
          symbol,
          isin: typeof f.isin === "string" && f.isin.trim() ? f.isin.trim().toUpperCase() : null,
          ftSymbol: typeof f.ftSymbol === "string" && f.ftSymbol.trim() ? f.ftSymbol.trim() : null,
          name: (typeof f.name === "string" && f.name.trim() ? f.name.trim() : symbol).slice(0, 140),
          shortName: (
            typeof f.shortName === "string" && f.shortName.trim() ? f.shortName.trim() : symbol
          ).slice(0, 48),
          category: (
            typeof f.category === "string" && f.category.trim() ? f.category.trim() : "Activo"
          ).slice(0, 48),
          currency: (
            typeof f.currency === "string" && f.currency.trim() ? f.currency.trim() : "EUR"
          ).slice(0, 4),
          ocf:
            isFiniteNumber(f.ocf) && f.ocf >= 0 && f.ocf <= 0.2
              ? Number(f.ocf.toFixed(6))
              : null,
          targetWeight: Number((isFiniteNumber(f.targetWeight) ? f.targetWeight : 0).toFixed(6)),
          shares: Number((isFiniteNumber(f.shares) ? f.shares : 0).toFixed(6)),
          ...(customFactsheet ? { customFactsheet } : {}),
        });
      }

      if (Math.abs(weightSum - 1) > 0.002) {
        errors.push(
          `La suma de pesos objetivo en '${pname || pid}' debe ser 100% (actual: ${(weightSum * 100).toFixed(2)}%).`,
        );
      }

      normalizedPortfolios.push({
        id: pid,
        name: pname.slice(0, 64),
        currency: "EUR",
        contributions: {
          totalContributedEur: Number((totalContributedEur ?? 0).toFixed(2)),
        },
        funds: normFunds,
      });
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, migratedFromV1: false };
  }

  const activeId = raw.activePortfolioId!.trim();
  const validActiveId =
    activeId === ALL_PORTFOLIOS_ID || seenPortfolioIds.has(activeId)
      ? activeId
      : normalizedPortfolios[0]!.id;

  return {
    valid: true,
    errors: [],
    migratedFromV1: false,
    normalized: {
      schemaVersion: 2,
      updatedAt: raw.updatedAt!,
      activePortfolioId: validActiveId,
      display: sanitizeDisplay(raw.display),
      portfolios: normalizedPortfolios,
    },
  };
}

/** Legacy v1 validator kept for backward-compatibility tests. */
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
    if (
      !isFiniteNumber(display.backgroundOpacity) ||
      display.backgroundOpacity < 0.65 ||
      display.backgroundOpacity > 1.0
    ) {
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
      display: sanitizeDisplay(raw.display),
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

export function sortHoldingsByWeight(funds: readonly AssetHoldingConfig[]): AssetHoldingConfig[] {
  return [...funds].sort((a, b) => {
    const wDiff = b.targetWeight - a.targetWeight;
    if (Math.abs(wDiff) > 1e-6) return wDiff;
    const sDiff = b.shares - a.shares;
    if (Math.abs(sDiff) > 1e-6) return sDiff;
    return (a.shortName || a.symbol).localeCompare(b.shortName || b.symbol, "es");
  });
}

/**
 * Resolves either a specific portfolio by id or merges all portfolios when
 * targetId === ALL_PORTFOLIOS_ID ("__ALL__").
 */
export function resolveEffectivePortfolio(
  config: PortfolioConfigV2,
  targetId?: string,
  seriesMap?: SeriesPriceLookup,
): EffectivePortfolio {
  const id = targetId ?? config.activePortfolioId;
  if (id === ALL_PORTFOLIOS_ID && config.portfolios.length > 1) {
    const marketValues = config.portfolios.map((p) => {
      let sum = 0;
      for (const h of p.funds) {
        if (h.shares > 0) {
          const nav = getLatestNavFromLookup(seriesMap, h);
          if (nav > 0) sum += h.shares * nav;
        }
      }
      return sum;
    });
    const totalMarketEur = marketValues.reduce((acc, v) => acc + v, 0);
    const totalContributed = config.portfolios.reduce(
      (acc, p) => acc + p.contributions.totalContributedEur,
      0,
    );
    const allHaveMarketValue = marketValues.every((v) => v > 0);
    const effValues = config.portfolios.map((p, idx) =>
      allHaveMarketValue
        ? marketValues[idx]!
        : marketValues[idx]! > 0
          ? marketValues[idx]!
          : p.contributions.totalContributedEur,
    );
    const totalEffValue = allHaveMarketValue
      ? totalMarketEur
      : effValues.reduce((acc, v) => acc + v, 0);

    const portfolioWeights = config.portfolios.map((_p, idx) =>
      totalEffValue > 0 ? effValues[idx]! / totalEffValue : 1 / config.portfolios.length,
    );

    const portfolioBreakdown: PortfolioWeightShare[] = config.portfolios
      .map((p, idx) => ({
        id: p.id,
        name: p.name,
        weightRatio: Number(portfolioWeights[idx]!.toFixed(6)),
        valueEur: marketValues[idx]! > 0 ? Number(marketValues[idx]!.toFixed(2)) : null,
      }))
      .sort((a, b) => b.weightRatio - a.weightRatio);

    const bySymbol = new Map<string, AssetHoldingConfig>();
    config.portfolios.forEach((portfolio, pIdx) => {
      const pw = portfolioWeights[pIdx]!;
      const pWeightSum =
        portfolio.funds.reduce((acc, f) => acc + Math.max(0, f.targetWeight), 0) || 1;
      for (const holding of portfolio.funds) {
        const key = holding.symbol.toUpperCase();
        const scaledWeight = (Math.max(0, holding.targetWeight) / pWeightSum) * pw;
        const existing = bySymbol.get(key);
        if (existing) {
          existing.targetWeight += scaledWeight;
          existing.shares += holding.shares;
          existing.ocf = existing.ocf ?? holding.ocf ?? null;
          existing.customFactsheet = existing.customFactsheet ?? holding.customFactsheet ?? null;
        } else {
          bySymbol.set(key, {
            ...holding,
            targetWeight: scaledWeight,
          });
        }
      }
    });

    const mergedFunds = sortHoldingsByWeight(
      normalizeWeights(
        Array.from(bySymbol.values()).map((f) => ({
          ...f,
          shares: Number(f.shares.toFixed(6)),
        })),
      ),
    );

    return {
      id: ALL_PORTFOLIOS_ID,
      name: "Todas las carteras",
      isConsolidated: true,
      portfolioCount: config.portfolios.length,
      portfolioBreakdown,
      entry: {
        id: ALL_PORTFOLIOS_ID,
        name: "Todas las carteras",
        currency: "EUR",
        contributions: {
          totalContributedEur: Number(totalContributed.toFixed(2)),
        },
        funds: mergedFunds,
      },
    };
  }

  const found =
    config.portfolios.find((p) => p.id === id) ??
    config.portfolios.find((p) => p.id === config.activePortfolioId) ??
    config.portfolios[0]!;

  return {
    id: found.id,
    name: found.name,
    isConsolidated: false,
    portfolioCount: config.portfolios.length,
    entry: found,
  };
}

export function mergeConfigConflict<T extends { updatedAt: string }>(
  local: T,
  remote: T,
): { winner: "local" | "remote"; config: T } {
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
