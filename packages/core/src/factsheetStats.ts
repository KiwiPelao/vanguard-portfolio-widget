import { getFundByIsin, type AnnualReturnPoint, type NameWeight } from "./funds.ts";
import { alignSeriesLOCF, findSeriesForHolding, type FundNavSeries, type NavPoint, type NavSeriesMap, type PortfolioSummaryAnalytics } from "./analytics.ts";
import {
  BENCHMARK_SERIES_KEY,
  DEFAULT_RISK_FREE_RATE,
  type AssetHoldingConfig,
  type CustomFactsheetOverride,
  type PortfolioEntry,
} from "./schema.ts";

export type HorizonKey = "1A" | "3A" | "5A" | "10A";

export interface HorizonRiskMetrics {
  horizon: HorizonKey;
  annualizedReturnPct: number | null;
  volatilityPct: number | null;
  sharpeRatio: number | null;
  beta: number | null;
  sampleDays: number;
}

export interface AnnualBarPoint {
  year: number;
  returnPct: number;
  isPartialYear?: boolean;
}

export interface ExternalHoldingsData {
  ftSymbol?: string | null;
  asOfDate?: string | null;
  top10TotalPct: number | null;
  topHoldings: NameWeight[];
  sectors: NameWeight[];
  markets: NameWeight[];
}

export interface ResolvedFactsheetView {
  kind: "fund" | "portfolio";
  title: string;
  subtitle: string;
  metaLine: string;
  sourceLabel: string;
  coveragePct: number;
  asOfDate: string | null;
  ocf: number | null;
  ocfPartial: boolean;
  pe: number | null;
  pb: number | null;
  roe: number | null;
  dividendYield: number | null;
  sri: number | null;
  holdingsCount: number | null;
  horizons: HorizonRiskMetrics[];
  annualReturns: AnnualBarPoint[];
  top10TotalPct: number | null;
  topHoldings: NameWeight[];
  sectors: NameWeight[];
  markets: NameWeight[];
  hasCustomOverride: boolean;
}

const HORIZON_SPECS: ReadonlyArray<{ key: HorizonKey; years: number; minDays: number }> = [
  { key: "1A", years: 1, minDays: 330 },
  { key: "3A", years: 3, minDays: 1050 },
  { key: "5A", years: 5, minDays: 1750 },
  { key: "10A", years: 10, minDays: 3450 },
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseIsoMs(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function cleanSortedPoints(points: readonly NavPoint[]): NavPoint[] {
  const map = new Map<string, number>();
  for (const p of points) {
    if (Number.isFinite(p.nav) && p.nav > 0) {
      map.set(p.date.slice(0, 10), p.nav);
    }
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, nav]) => ({ date, nav }));
}

function subtractYearsIso(iso: string, years: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC((y ?? 1970) - years, (m ?? 1) - 1, 1));
  const lastDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d ?? 1, lastDay));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes annualized return (CAGR), annualized volatility, Sharpe ratio (Rf = 2.0% default),
 * and Beta vs benchmark (MSCI World EUR) for 1A / 3A / 5A / 10A horizons.
 */
export function computeHorizonMetrics(
  rawPoints: readonly NavPoint[],
  rawBenchmarkPoints?: readonly NavPoint[],
  riskFreeRate = DEFAULT_RISK_FREE_RATE,
): HorizonRiskMetrics[] {
  const points = cleanSortedPoints(rawPoints);
  if (points.length < 2) {
    return HORIZON_SPECS.map((h) => ({
      horizon: h.key,
      annualizedReturnPct: null,
      volatilityPct: null,
      sharpeRatio: null,
      beta: null,
      sampleDays: 0,
    }));
  }

  const benchMap = new Map<string, number>();
  if (rawBenchmarkPoints && rawBenchmarkPoints.length >= 2) {
    for (const bp of cleanSortedPoints(rawBenchmarkPoints)) {
      benchMap.set(bp.date, bp.nav);
    }
  }
  const benchDates = Array.from(benchMap.keys()).sort();

  // Build LOCF benchmark lookup aligned to asset dates for Beta calculation
  const alignedBenchNavs: Array<number | null> = new Array(points.length).fill(null);
  if (benchDates.length > 0) {
    let bIdx = 0;
    let lastB: number | null = null;
    for (let i = 0; i < points.length; i++) {
      const d = points[i]!.date;
      while (bIdx < benchDates.length && benchDates[bIdx]! <= d) {
        lastB = benchMap.get(benchDates[bIdx]!) ?? lastB;
        bIdx++;
      }
      alignedBenchNavs[i] = lastB;
    }
  }

  const lastPt = points[points.length - 1]!;
  const lastMs = parseIsoMs(lastPt.date);

  return HORIZON_SPECS.map(({ key, years, minDays }) => {
    const targetIso = subtractYearsIso(lastPt.date, years);
    let startIdx = 0;
    let foundAnchor = false;
    for (let i = 0; i < points.length - 1; i++) {
      if (points[i]!.date <= targetIso) {
        startIdx = i;
        foundAnchor = true;
      } else {
        break;
      }
    }

    const startPt = points[startIdx]!;
    const elapsedDays = (lastMs - parseIsoMs(startPt.date)) / MS_PER_DAY;
    const sampleDays = points.length - 1 - startIdx;
    if ((!foundAnchor && elapsedDays < minDays) || elapsedDays < minDays || sampleDays < 120) {
      return {
        horizon: key,
        annualizedReturnPct: null,
        volatilityPct: null,
        sharpeRatio: null,
        beta: null,
        sampleDays,
      };
    }

    const cagr = Math.pow(lastPt.nav / startPt.nav, 365.25 / elapsedDays) - 1;

    const returns: number[] = [];
    const pairedAsset: number[] = [];
    const pairedBench: number[] = [];

    for (let i = startIdx + 1; i < points.length; i++) {
      const prev = points[i - 1]!.nav;
      const curr = points[i]!.nav;
      if (prev <= 0 || curr <= 0) continue;
      const rA = curr / prev - 1;
      returns.push(rA);

      const bPrev = alignedBenchNavs[i - 1];
      const bCurr = alignedBenchNavs[i];
      if (bPrev !== null && bCurr !== null && bPrev > 0 && bCurr > 0) {
        const rB = bCurr / bPrev - 1;
        // Skip duplicate LOCF flat pairs where benchmark hasn't moved only? Keep actual daily series.
        pairedAsset.push(rA);
        pairedBench.push(rB);
      }
    }

    let volatility: number | null = null;
    if (returns.length >= 60) {
      const mean = returns.reduce((acc, v) => acc + v, 0) / returns.length;
      const variance =
        returns.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / (returns.length - 1);
      volatility = Math.sqrt(Math.max(0, variance)) * Math.sqrt(252);
    }

    const sharpeRatio =
      volatility !== null && volatility > 1e-6 ? (cagr - riskFreeRate) / volatility : null;

    let beta: number | null = null;
    if (pairedAsset.length >= 60) {
      const n = pairedAsset.length;
      const meanA = pairedAsset.reduce((acc, v) => acc + v, 0) / n;
      const meanB = pairedBench.reduce((acc, v) => acc + v, 0) / n;
      let cov = 0;
      let varB = 0;
      for (let i = 0; i < n; i++) {
        const dB = pairedBench[i]! - meanB;
        cov += (pairedAsset[i]! - meanA) * dB;
        varB += dB * dB;
      }
      if (varB > 1e-10) {
        beta = cov / varB;
      }
    }

    return {
      horizon: key,
      annualizedReturnPct: Number((cagr * 100).toFixed(2)),
      volatilityPct: volatility !== null ? Number((volatility * 100).toFixed(2)) : null,
      sharpeRatio: sharpeRatio !== null ? Number(sharpeRatio.toFixed(2)) : null,
      beta: beta !== null ? Number(beta.toFixed(2)) : null,
      sampleDays: returns.length,
    };
  });
}

/**
 * Computes calendar-year returns from daily NAV points and optionally backfills
 * earlier missing years from Vanguard's official embedded annualReturns.
 */
export function computeAnnualReturnsFromSeries(
  rawPoints: readonly NavPoint[],
  fallbackCatalogAnnual?: readonly AnnualReturnPoint[],
): AnnualBarPoint[] {
  const points = cleanSortedPoints(rawPoints);
  const byYear = new Map<number, NavPoint[]>();
  for (const p of points) {
    const year = Number(p.date.slice(0, 4));
    if (!Number.isFinite(year)) continue;
    const arr = byYear.get(year);
    if (arr) arr.push(p);
    else byYear.set(year, [p]);
  }

  const computed = new Map<number, AnnualBarPoint>();
  const years = Array.from(byYear.keys()).sort((a, b) => a - b);
  for (const year of years) {
    const arr = byYear.get(year)!;
    const prevArr = byYear.get(year - 1);
    const startPt = prevArr && prevArr.length > 0 ? prevArr[prevArr.length - 1]! : arr[0]!;
    const endPt = arr[arr.length - 1]!;
    const isPartialYear = !prevArr && arr.length < 210;
    if (arr.length < 30 && !prevArr) continue;
    if (startPt.nav > 0 && endPt.nav > 0) {
      computed.set(year, {
        year,
        returnPct: Number(((endPt.nav / startPt.nav - 1) * 100).toFixed(2)),
        isPartialYear,
      });
    }
  }

  if (fallbackCatalogAnnual) {
    for (const item of fallbackCatalogAnnual) {
      const existing = computed.get(item.year);
      if (!existing || existing.isPartialYear) {
        computed.set(item.year, { year: item.year, returnPct: item.fundPct });
      }
    }
  }

  return Array.from(computed.values())
    .sort((a, b) => a.year - b.year)
    .slice(-10);
}

const SECTOR_MAP: Readonly<Record<string, string>> = {
  technology: "Tecnologías de la información",
  "information technology": "Tecnologías de la información",
  "tecnologías de la información": "Tecnologías de la información",
  healthcare: "Sanidad",
  "health care": "Sanidad",
  sanidad: "Sanidad",
  "financial services": "Finanzas",
  financials: "Finanzas",
  finanzas: "Finanzas",
  "consumer cyclical": "Consumo discrecional",
  "consumer discretionary": "Consumo discrecional",
  "consumo discrecional": "Consumo discrecional",
  "consumer defensive": "Bienes de consumo básicos",
  "consumer staples": "Bienes de consumo básicos",
  "bienes de consumo básicos": "Bienes de consumo básicos",
  "communication services": "Comunicaciones",
  telecom: "Comunicaciones",
  comunicaciones: "Comunicaciones",
  industrials: "Industriales",
  industriales: "Industriales",
  "basic materials": "Materiales",
  materials: "Materiales",
  materiales: "Materiales",
  energy: "Energía",
  energía: "Energía",
  utilities: "Servicios públicos",
  "servicios públicos": "Servicios públicos",
  "real estate": "Inmobiliario",
  inmobiliario: "Inmobiliario",
};

export function normalizeSectorName(raw: string): string {
  const clean = raw.trim();
  return SECTOR_MAP[clean.toLowerCase()] ?? clean;
}

const REGION_MAP: Readonly<Record<string, string>> = {
  "united states": "Estados Unidos",
  "estados unidos": "Estados Unidos",
  "united kingdom": "Reino Unido",
  "reino unido": "Reino Unido",
  japan: "Japón",
  japón: "Japón",
  eurozone: "Zona Euro",
  "zona euro": "Zona Euro",
  "europe - ex euro": "Europa ex-Euro",
  "europe ex euro": "Europa ex-Euro",
  "europe - emerging": "Europa Emergente",
  "greater europe": "Europa",
  "developed asia": "Asia Desarrollada",
  "emerging asia": "Asia Emergente",
  "asia pacific": "Asia-Pacífico",
  "greater asia": "Asia",
  "latin america": "Latinoamérica",
  canada: "Canadá",
  canadá: "Canadá",
  "middle east": "Oriente Medio",
  africa: "África",
  áfrica: "África",
  australasia: "Australia y Pacífico",
  switzerland: "Suiza",
  france: "Francia",
  germany: "Alemania",
  netherlands: "Países Bajos",
  spain: "España",
  italy: "Italia",
  sweden: "Suecia",
  denmark: "Dinamarca",
  china: "China",
  taiwan: "Taiwán",
  india: "India",
  "south korea": "Corea del Sur",
  brazil: "Brasil",
  australia: "Australia",
};

export function normalizeRegionName(raw: string): string {
  const clean = raw.trim();
  return REGION_MAP[clean.toLowerCase()] ?? clean;
}

export function cleanHoldingName(raw: string): string {
  return raw
    .replace(/\s+[A-Z0-9.]{1,8}:[A-Z]{2,5}$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalHoldingKey(raw: string): string {
  return cleanHoldingName(raw)
    .toLowerCase()
    .replace(/[.,]/g, "")
    .replace(/\b(incorporated|corporation|corp|inc|limited|ltd|plc|sa|se|ag|nv|ab|co|class [ab])\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeWeightedList(
  entries: ReadonlyArray<{ items: readonly NameWeight[]; weight: number; normalizeFn: (s: string) => string; keyFn?: (s: string) => string }>,
  limit = 10,
): NameWeight[] {
  const totalWeight = entries.reduce((acc, e) => acc + e.weight, 0);
  if (totalWeight <= 0) return [];
  const acc = new Map<string, { name: string; sum: number }>();

  for (const e of entries) {
    const wNorm = e.weight / totalWeight;
    for (const item of e.items) {
      if (!Number.isFinite(item.weightPct) || item.weightPct <= 0) continue;
      const displayName = e.normalizeFn(item.name);
      const key = e.keyFn ? e.keyFn(displayName) : displayName.toLowerCase();
      if (!key) continue;
      const existing = acc.get(key);
      if (existing) {
        existing.sum += item.weightPct * wNorm;
        if (displayName.length < existing.name.length && displayName.length >= 4) {
          existing.name = displayName;
        }
      } else {
        acc.set(key, { name: displayName, sum: item.weightPct * wNorm });
      }
    }
  }

  return Array.from(acc.values())
    .sort((a, b) => b.sum - a.sum)
    .slice(0, limit)
    .map((x) => ({ name: x.name, weightPct: Number(x.sum.toFixed(1)) }));
}

export function parseManualWeightsText(raw: string): NameWeight[] {
  const out: NameWeight[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(.+?)\s*[;\t|]+\s*([0-9]+(?:[.,][0-9]+)?)\s*%?$/) ??
      trimmed.match(/^(.+?)\s{2,}([0-9]+(?:[.,][0-9]+)?)\s*%?$/) ??
      trimmed.match(/^(.+?)\s+([0-9]+(?:[.,][0-9]+)?)\s*%$/);
    if (!match) continue;
    const name = match[1]!.trim();
    const val = Number.parseFloat(match[2]!.replace(",", "."));
    if (name && Number.isFinite(val) && val > 0 && val <= 100) {
      out.push({ name, weightPct: Number(val.toFixed(2)) });
    }
  }
  return out.sort((a, b) => b.weightPct - a.weightPct).slice(0, 15);
}

export function formatManualWeightsText(items: readonly NameWeight[]): string {
  return items
    .map((i) => `${i.name}; ${i.weightPct.toLocaleString("es-ES", { maximumFractionDigits: 2 })}`)
    .join("\n");
}

function resolveHoldingRawFactsheet(
  holding: AssetHoldingConfig,
  external?: ExternalHoldingsData | null,
): {
  sourceLabel: string;
  asOfDate: string | null;
  top10TotalPct: number | null;
  topHoldings: NameWeight[];
  sectors: NameWeight[];
  markets: NameWeight[];
  pe: number | null;
  pb: number | null;
  roe: number | null;
  dividendYield: number | null;
  sri: number | null;
  holdingsCount: number | null;
  hasData: boolean;
  hasCustomOverride: boolean;
} {
  const def = holding.isin ? getFundByIsin(holding.isin) : undefined;
  const custom: CustomFactsheetOverride | null | undefined = holding.customFactsheet;

  if (
    custom &&
    (custom.topHoldings.length > 0 || custom.sectors.length > 0 || custom.markets.length > 0)
  ) {
    const computedTop10 =
      custom.top10TotalPct ??
      (custom.topHoldings.length > 0
        ? Number(custom.topHoldings.slice(0, 10).reduce((a, h) => a + h.weightPct, 0).toFixed(1))
        : null);
    return {
      sourceLabel: "Datos manuales",
      asOfDate: custom.asOfDate ?? null,
      top10TotalPct: computedTop10,
      topHoldings: custom.topHoldings.slice(0, 10),
      sectors: custom.sectors.map((s) => ({ ...s, name: normalizeSectorName(s.name) })),
      markets: custom.markets.map((m) => ({ ...m, name: normalizeRegionName(m.name) })),
      pe: custom.pe ?? def?.factsheet.pe ?? null,
      pb: def?.factsheet.pb ?? null,
      roe: def?.factsheet.roe ?? null,
      dividendYield: custom.dividendYield ?? def?.factsheet.dividendYield ?? null,
      sri: custom.sri ?? def?.factsheet.sri ?? null,
      holdingsCount: def?.factsheet.holdingsCount ?? null,
      hasData: true,
      hasCustomOverride: true,
    };
  }

  if (def) {
    return {
      sourceLabel: "Vanguard oficial",
      asOfDate: def.factsheet.asOfDate,
      top10TotalPct: def.factsheet.top10TotalPct,
      topHoldings: def.factsheet.topHoldings.slice(0, 10),
      sectors: def.factsheet.sectors.map((s) => ({ ...s, name: normalizeSectorName(s.name) })),
      markets: def.factsheet.markets.map((m) => ({ ...m, name: normalizeRegionName(m.name) })),
      pe: def.factsheet.pe,
      pb: def.factsheet.pb,
      roe: def.factsheet.roe,
      dividendYield: def.factsheet.dividendYield,
      sri: def.factsheet.sri,
      holdingsCount: def.factsheet.holdingsCount,
      hasData: true,
      hasCustomOverride: false,
    };
  }

  if (
    external &&
    (external.topHoldings.length > 0 || external.sectors.length > 0 || external.markets.length > 0)
  ) {
    const computedTop10 =
      external.top10TotalPct ??
      (external.topHoldings.length > 0
        ? Number(external.topHoldings.slice(0, 10).reduce((a, h) => a + h.weightPct, 0).toFixed(1))
        : null);
    return {
      sourceLabel: "Financial Times",
      asOfDate: external.asOfDate ?? null,
      top10TotalPct: computedTop10,
      topHoldings: external.topHoldings.slice(0, 10).map((h) => ({ ...h, name: cleanHoldingName(h.name) })),
      sectors: external.sectors.map((s) => ({ ...s, name: normalizeSectorName(s.name) })),
      markets: external.markets.map((m) => ({ ...m, name: normalizeRegionName(m.name) })),
      pe: null,
      pb: null,
      roe: null,
      dividendYield: null,
      sri: null,
      holdingsCount: null,
      hasData: true,
      hasCustomOverride: false,
    };
  }

  return {
    sourceLabel: "Sin holdings (solo histórico)",
    asOfDate: null,
    top10TotalPct: null,
    topHoldings: [],
    sectors: [],
    markets: [],
    pe: null,
    pb: null,
    roe: null,
    dividendYield: null,
    sri: null,
    holdingsCount: null,
    hasData: false,
    hasCustomOverride: false,
  };
}

export function buildFundFactsheetView(
  holding: AssetHoldingConfig,
  seriesMap: NavSeriesMap,
  externalHoldings?: ExternalHoldingsData | null,
): ResolvedFactsheetView {
  const def = holding.isin ? getFundByIsin(holding.isin) : undefined;
  const series = findSeriesForHolding(seriesMap, holding);
  const bench = seriesMap[BENCHMARK_SERIES_KEY];
  const raw = resolveHoldingRawFactsheet(holding, externalHoldings);
  const horizons = computeHorizonMetrics(series?.points ?? [], bench?.points);
  const annualReturns = computeAnnualReturnsFromSeries(
    series?.points ?? [],
    def?.factsheet.annualReturns,
  );
  const subtitleParts = [holding.category, holding.isin ?? holding.symbol].filter(Boolean);
  return {
    kind: "fund",
    title: holding.shortName || def?.shortName || holding.symbol,
    subtitle: subtitleParts.join(" · "),
    metaLine: `${holding.name || def?.fullName || holding.symbol} · ${raw.sourceLabel}${raw.asOfDate ? ` (${raw.asOfDate})` : ""}`,
    sourceLabel: raw.sourceLabel,
    coveragePct: raw.hasData ? 100 : 0,
    asOfDate: raw.asOfDate,
    ocf: holding.ocf ?? def?.factsheet.ocf ?? null,
    ocfPartial: false,
    pe: raw.pe,
    pb: raw.pb,
    roe: raw.roe,
    dividendYield: raw.dividendYield,
    sri: raw.sri,
    holdingsCount: raw.holdingsCount,
    horizons,
    annualReturns,
    top10TotalPct: raw.top10TotalPct,
    topHoldings: raw.topHoldings,
    sectors: raw.sectors.slice(0, 8),
    markets: raw.markets.slice(0, 8),
    hasCustomOverride: raw.hasCustomOverride,
  };
}

function buildWeightedPortfolioPoints(
  holdings: readonly AssetHoldingConfig[],
  weights: readonly number[],
  seriesMap: NavSeriesMap,
): NavPoint[] {
  const avail: Array<{ id: string; w: number; s: FundNavSeries }> = [];
  for (let i = 0; i < holdings.length; i++) {
    const s = findSeriesForHolding(seriesMap, holdings[i]!);
    if (s && s.points.length >= 2) {
      avail.push({ id: holdings[i]!.id, w: weights[i]!, s });
    }
  }
  if (avail.length === 0) return [];
  const totalW = avail.reduce((acc, a) => acc + a.w, 0) || 1;
  const localMap: NavSeriesMap = {};
  for (const a of avail) localMap[a.id] = a.s;

  const aligned = alignSeriesLOCF(localMap, avail.map((a) => a.id));
  const { dates, navsByIsin } = aligned;
  if (dates.length < 2) return [];

  const points: NavPoint[] = [{ date: dates[0]!, nav: 100 }];
  let idx = 100;
  for (let t = 1; t < dates.length; t++) {
    let dayRet = 0;
    for (const a of avail) {
      const arr = navsByIsin[a.id]!;
      dayRet += (a.w / totalW) * (arr[t]! / arr[t - 1]! - 1);
    }
    idx *= 1 + dayRet;
    points.push({ date: dates[t]!, nav: idx });
  }
  return points;
}

export function buildPortfolioFactsheetView(
  title: string,
  entry: PortfolioEntry,
  analytics: PortfolioSummaryAnalytics | null,
  seriesMap: NavSeriesMap,
  externalHoldingsById: Readonly<Record<string, ExternalHoldingsData | null | undefined>>,
): ResolvedFactsheetView {
  const nonZero = entry.funds.filter((h) => h.targetWeight > 0 || h.shares > 0);
  const active = nonZero.length > 0 ? nonZero : entry.funds;
  const allHaveShares = active.length > 0 && active.every((h) => h.shares > 0);

  let latestTotalEur = 0;
  const liveValues = active.map((h) => {
    const s = findSeriesForHolding(seriesMap, h);
    const last = s && s.points.length > 0 ? s.points[s.points.length - 1]!.nav : 0;
    const val = h.shares * last;
    latestTotalEur += val;
    return val;
  });

  const wSum = active.reduce((acc, h) => acc + Math.max(0, h.targetWeight), 0) || 1;
  const weights = active.map((h, i) =>
    allHaveShares && latestTotalEur > 0 ? liveValues[i]! / latestTotalEur : Math.max(0, h.targetWeight) / wSum,
  );

  const compositePoints = buildWeightedPortfolioPoints(active, weights, seriesMap);
  const bench = seriesMap[BENCHMARK_SERIES_KEY];
  const horizons = computeHorizonMetrics(compositePoints, bench?.points);

  // Backfill earlier annual returns via weighted average of constituent annual returns
  const annualByYear = new Map<number, { sum: number; w: number }>();
  active.forEach((h, i) => {
    const def = h.isin ? getFundByIsin(h.isin) : undefined;
    const s = findSeriesForHolding(seriesMap, h);
    const ann = computeAnnualReturnsFromSeries(s?.points ?? [], def?.factsheet.annualReturns);
    for (const pt of ann) {
      const prev = annualByYear.get(pt.year) ?? { sum: 0, w: 0 };
      prev.sum += pt.returnPct * weights[i]!;
      prev.w += weights[i]!;
      annualByYear.set(pt.year, prev);
    }
  });
  const fallbackPortfolioAnnual: AnnualReturnPoint[] = Array.from(annualByYear.entries())
    .filter(([, v]) => v.w >= 0.5)
    .map(([year, v]) => ({ year, fundPct: Number((v.sum / v.w).toFixed(2)), benchmarkPct: 0, period: String(year) }));
  const annualReturns = computeAnnualReturnsFromSeries(compositePoints, fallbackPortfolioAnnual);

  const coveredEntriesHoldings: Array<{ items: readonly NameWeight[]; weight: number; normalizeFn: (s: string) => string; keyFn?: (s: string) => string }> = [];
  const coveredEntriesSectors: Array<{ items: readonly NameWeight[]; weight: number; normalizeFn: (s: string) => string }> = [];
  const coveredEntriesMarkets: Array<{ items: readonly NameWeight[]; weight: number; normalizeFn: (s: string) => string }> = [];

  let coveredWeight = 0;
  let peSum = 0, peW = 0;
  let pbSum = 0, pbW = 0;
  let roeSum = 0, roeW = 0;
  let divSum = 0, divW = 0;
  let sriSum = 0, sriW = 0;
  let holdingsTotal = 0;
  let hasHoldingsCount = false;

  active.forEach((h, i) => {
    const w = weights[i]!;
    const raw = resolveHoldingRawFactsheet(h, externalHoldingsById[h.id] ?? externalHoldingsById[h.symbol]);
    if (raw.hasData) {
      coveredWeight += w;
      if (raw.topHoldings.length > 0) {
        coveredEntriesHoldings.push({
          items: raw.topHoldings,
          weight: w,
          normalizeFn: cleanHoldingName,
          keyFn: canonicalHoldingKey,
        });
      }
      if (raw.sectors.length > 0) {
        coveredEntriesSectors.push({
          items: raw.sectors,
          weight: w,
          normalizeFn: normalizeSectorName,
        });
      }
      if (raw.markets.length > 0) {
        coveredEntriesMarkets.push({
          items: raw.markets,
          weight: w,
          normalizeFn: normalizeRegionName,
        });
      }
    }
    if (raw.pe !== null) { peSum += raw.pe * w; peW += w; }
    if (raw.pb !== null) { pbSum += raw.pb * w; pbW += w; }
    if (raw.roe !== null) { roeSum += raw.roe * w; roeW += w; }
    if (raw.dividendYield !== null) { divSum += raw.dividendYield * w; divW += w; }
    if (raw.sri !== null) { sriSum += raw.sri * w; sriW += w; }
    if (raw.holdingsCount !== null) {
      holdingsTotal += raw.holdingsCount;
      hasHoldingsCount = true;
    }
  });

  const topHoldings = mergeWeightedList(coveredEntriesHoldings, 10);
  const sectors = mergeWeightedList(coveredEntriesSectors, 8);
  const markets = mergeWeightedList(coveredEntriesMarkets, 8);
  const top10TotalPct =
    topHoldings.length > 0
      ? Number(topHoldings.reduce((acc, item) => acc + item.weightPct, 0).toFixed(1))
      : null;
  const coveragePct = Math.round(Math.min(1, coveredWeight) * 100);

  return {
    kind: "portfolio",
    title,
    subtitle: `Ficha ponderada · ${active.length} fondo(s)`,
    metaLine: `Agregado por ${allHaveShares ? "peso real en €" : "peso objetivo"} · Cobertura holdings: ${coveragePct}%`,
    sourceLabel: "Cartera ponderada",
    coveragePct,
    asOfDate: analytics?.lastNavDate ?? null,
    ocf: analytics?.weightedOcf ?? null,
    ocfPartial: Boolean(analytics?.weightedOcfPartial),
    pe: peW > 0 ? Number((peSum / peW).toFixed(1)) : null,
    pb: pbW > 0 ? Number((pbSum / pbW).toFixed(1)) : null,
    roe: roeW > 0 ? Number((roeSum / roeW).toFixed(1)) : null,
    dividendYield: divW > 0 ? Number((divSum / divW).toFixed(1)) : null,
    sri: sriW > 0 ? Math.round(sriSum / sriW) : null,
    holdingsCount: hasHoldingsCount ? holdingsTotal : null,
    horizons,
    annualReturns,
    top10TotalPct,
    topHoldings,
    sectors,
    markets,
    hasCustomOverride: false,
  };
}
