import { getFundByIsin } from "./funds.ts";
import {
  migrateConfigToV2,
  resolveEffectivePortfolio,
  type AssetHoldingConfig,
  type PortfolioConfigV1,
  type PortfolioConfigV2,
  type PortfolioEntry,
  type PortfolioWeightShare,
  type TimeRange,
} from "./schema.ts";

export interface NavPoint {
  date: string; // YYYY-MM-DD
  nav: number;
}

export interface FundNavSeries {
  isin: string;
  source: string;
  symbol?: string;
  nativeCurrency?: string;
  isStale?: boolean;
  points: NavPoint[];
}

export type NavSeriesMap = Record<string, FundNavSeries>;

export interface AlignedNavMatrix {
  dates: string[];
  navsByIsin: Record<string, number[]>;
}

export interface PortfolioChartPoint {
  date: string;
  returnPct: number;
  indexValue: number;
  eurValue: number | null;
}

export interface FundSparklinePoint {
  date: string;
  returnPct: number;
  nav: number;
}

export interface FundAnalytics {
  id: string;
  symbol: string;
  isin: string | null;
  shortName: string;
  fullName: string;
  category: string;
  currency: string;
  hasFactsheet: boolean;
  targetWeight: number;
  realWeight: number | null;
  weightDriftPct: number | null; // real% - target%
  shares: number;
  ocf: number | null;
  latestNav: number;
  lastNavDate: string;
  dailyReturnPct: number;
  periodReturnPct: number;
  valueEur: number | null;
  periodDeltaEur: number | null;
  source: string;
  isStale: boolean;
  sparkline: FundSparklinePoint[];
}

export interface PortfolioSummaryAnalytics {
  range: TimeRange;
  lastNavDate: string;
  baseDate: string;
  weightedOcf: number | null;
  weightedOcfPartial: boolean;
  hasRealPositions: boolean;
  periodReturnPct: number;
  dailyReturnPct: number;
  totalValueEur: number | null;
  periodDeltaEur: number | null;
  dailyDeltaEur: number | null;
  totalContributedEur: number;
  totalGainEur: number | null;
  totalGainPct: number | null;
  missingAssetIds: string[];
  hiddenCount: number;
  portfolioBreakdown?: PortfolioWeightShare[];
  chartPoints: PortfolioChartPoint[];
  funds: FundAnalytics[];
}

function normalizeDateKey(raw: string): string {
  return raw.slice(0, 10);
}

/**
 * Looks up a NAV series by holding id, Yahoo symbol, or ISIN for full backward
 * compatibility with snapshot/cache entries keyed by ISIN.
 */
export function findSeriesForHolding(
  seriesMap: NavSeriesMap,
  holding: Pick<AssetHoldingConfig, "id" | "symbol" | "isin">,
): FundNavSeries | undefined {
  return (
    seriesMap[holding.id] ??
    seriesMap[holding.symbol] ??
    seriesMap[holding.symbol.toUpperCase()] ??
    (holding.isin ? seriesMap[holding.isin] : undefined)
  );
}

/**
 * Aligns daily NAV series across all requested keys using LOCF
 * (Last Observation Carried Forward) starting from the latest first
 * observation among all funds so every series has a valid price on every date.
 */
export function alignSeriesLOCF(
  seriesMap: NavSeriesMap,
  keys: readonly string[],
): AlignedNavMatrix {
  const cleanedByKey: Record<string, Map<string, number>> = {};
  const allDatesSet = new Set<string>();
  let commonStartDate = "";

  for (const key of keys) {
    const series = seriesMap[key];
    if (!series || series.points.length === 0) {
      throw new Error(`Faltan datos NAV para el fondo ${key}.`);
    }
    const map = new Map<string, number>();
    for (const pt of series.points) {
      if (Number.isFinite(pt.nav) && pt.nav > 0) {
        const dKey = normalizeDateKey(pt.date);
        map.set(dKey, pt.nav);
      }
    }
    const sortedKeys = Array.from(map.keys()).sort();
    if (sortedKeys.length === 0) {
      throw new Error(`Serie NAV vacía o inválida para ${key}.`);
    }
    const firstDate = sortedKeys[0]!;
    if (commonStartDate === "" || firstDate > commonStartDate) {
      commonStartDate = firstDate;
    }
    cleanedByKey[key] = map;
    for (const d of sortedKeys) {
      allDatesSet.add(d);
    }
  }

  const dates = Array.from(allDatesSet)
    .filter((d) => d >= commonStartDate)
    .sort();

  const navsByIsin: Record<string, number[]> = {};
  for (const key of keys) {
    const map = cleanedByKey[key]!;
    const out: number[] = [];
    let lastKnown: number | undefined;

    for (const [d, v] of Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
      if (d <= commonStartDate) {
        lastKnown = v;
      } else {
        break;
      }
    }

    for (const d of dates) {
      const exact = map.get(d);
      if (exact !== undefined) {
        lastKnown = exact;
      }
      if (lastKnown === undefined) {
        throw new Error(`No hay observación previa para ${key} en ${d}.`);
      }
      out.push(lastKnown);
    }
    navsByIsin[key] = out;
  }

  return { dates, navsByIsin };
}

function formatUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseUtcDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function subtractMonthsUTC(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() - months;
  const d = date.getUTCDate();
  const target = new Date(Date.UTC(y, m, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target;
}

/**
 * Returns the start index inside alignedDates that acts as the 0% anchor for a range.
 * For YTD, anchors on the last trading day of the previous calendar year.
 */
export function resolveRangeStartIndex(alignedDates: readonly string[], range: TimeRange): number {
  if (alignedDates.length <= 1) return 0;
  const lastDateStr = alignedDates[alignedDates.length - 1]!;
  const lastDate = parseUtcDate(lastDateStr);

  let targetDateStr: string;
  switch (range) {
    case "1S": {
      const target = new Date(lastDate.getTime() - 7 * 24 * 60 * 60 * 1000);
      targetDateStr = formatUtcDate(target);
      break;
    }
    case "1M":
      targetDateStr = formatUtcDate(subtractMonthsUTC(lastDate, 1));
      break;
    case "3M":
      targetDateStr = formatUtcDate(subtractMonthsUTC(lastDate, 3));
      break;
    case "YTD":
      targetDateStr = `${lastDate.getUTCFullYear() - 1}-12-31`;
      break;
    case "1A":
      targetDateStr = formatUtcDate(subtractMonthsUTC(lastDate, 12));
      break;
    case "3A":
      targetDateStr = formatUtcDate(subtractMonthsUTC(lastDate, 36));
      break;
    case "5A":
      targetDateStr = formatUtcDate(subtractMonthsUTC(lastDate, 60));
      break;
  }

  let anchorIdx = 0;
  for (let i = 0; i < alignedDates.length - 1; i++) {
    if (alignedDates[i]! <= targetDateStr) {
      anchorIdx = i;
    } else {
      break;
    }
  }
  return anchorIdx;
}

function isPortfolioEntry(value: unknown): value is PortfolioEntry {
  return Boolean(value) && typeof value === "object" && !("schemaVersion" in (value as object));
}

/**
 * Computes full portfolio + per-asset analytics for the active timeframe.
 * Accepts PortfolioConfigV2, legacy PortfolioConfigV1, or a single PortfolioEntry.
 */
export function computePortfolioAnalytics(
  seriesMap: NavSeriesMap,
  configOrEntry: PortfolioConfigV2 | PortfolioConfigV1 | PortfolioEntry,
  range: TimeRange,
  portfolioId?: string,
): PortfolioSummaryAnalytics {
  const effective = isPortfolioEntry(configOrEntry)
    ? undefined
    : resolveEffectivePortfolio(migrateConfigToV2(configOrEntry), portfolioId, seriesMap);
  const entry: PortfolioEntry = effective ? effective.entry : (configOrEntry as PortfolioEntry);
  const portfolioBreakdown = effective?.portfolioBreakdown;

  const nonZeroHoldings = entry.funds.filter((h) => h.targetWeight > 0 || h.shares > 0);
  const activePool = nonZeroHoldings.length > 0 ? nonZeroHoldings : entry.funds;
  const hiddenCount = entry.funds.length - activePool.length;

  const missingAssetIds: string[] = [];
  const availableHoldings: AssetHoldingConfig[] = [];
  const normalizedSeriesMap: NavSeriesMap = {};

  for (const h of activePool) {
    const series = findSeriesForHolding(seriesMap, h);
    if (series && series.points.length > 0) {
      availableHoldings.push(h);
      normalizedSeriesMap[h.id] = series;
    } else {
      missingAssetIds.push(h.id);
    }
  }

  if (availableHoldings.length === 0) {
    throw new Error("Faltan datos NAV para los activos de la cartera.");
  }

  const keys = availableHoldings.map((h) => h.id);
  const weightSum = availableHoldings.reduce((acc, h) => acc + Math.max(0, h.targetWeight), 0);
  const weights = availableHoldings.map((h) =>
    weightSum > 0 ? Math.max(0, h.targetWeight) / weightSum : 1 / availableHoldings.length,
  );

  const aligned = alignSeriesLOCF(normalizedSeriesMap, keys);
  const { dates, navsByIsin } = aligned;
  const n = dates.length;
  const startIdx = resolveRangeStartIndex(dates, range);
  const baseDate = dates[startIdx]!;
  const lastNavDate = dates[n - 1]!;

  // Daily weighted model portfolio index (base 100 at startIdx)
  const indexSeries: number[] = new Array(n).fill(100);
  for (let t = startIdx + 1; t < n; t++) {
    let weightedDailyReturn = 0;
    for (let i = 0; i < keys.length; i++) {
      const arr = navsByIsin[keys[i]!]!;
      const prev = arr[t - 1]!;
      const curr = arr[t]!;
      weightedDailyReturn += weights[i]! * (curr / prev - 1);
    }
    indexSeries[t] = indexSeries[t - 1]! * (1 + weightedDailyReturn);
  }

  // Last-close 1D return for model portfolio
  let modelDailyReturnPct = 0;
  if (n >= 2) {
    for (let i = 0; i < keys.length; i++) {
      const arr = navsByIsin[keys[i]!]!;
      const prev = arr[n - 2]!;
      const curr = arr[n - 1]!;
      modelDailyReturnPct += weights[i]! * (curr / prev - 1) * 100;
    }
  }

  const hasRealPositions = availableHoldings.some((h) => h.shares > 0);
  const allHaveShares = availableHoldings.length > 0 && availableHoldings.every((h) => h.shares > 0);
  const eurSeries: number[] = hasRealPositions ? new Array(n).fill(0) : [];
  if (hasRealPositions) {
    for (let t = 0; t < n; t++) {
      let sum = 0;
      for (let i = 0; i < keys.length; i++) {
        sum += availableHoldings[i]!.shares * navsByIsin[keys[i]!]![t]!;
      }
      eurSeries[t] = sum;
    }
  }

  const totalValueEur = hasRealPositions ? eurSeries[n - 1]! : null;
  const baseEurValue = hasRealPositions ? eurSeries[startIdx]! : null;
  const prevEurValue = hasRealPositions && n >= 2 ? eurSeries[n - 2]! : null;

  const periodDeltaEur =
    hasRealPositions && totalValueEur !== null && baseEurValue !== null
      ? totalValueEur - baseEurValue
      : null;

  const dailyDeltaEur =
    hasRealPositions && totalValueEur !== null && prevEurValue !== null
      ? totalValueEur - prevEurValue
      : null;

  const effectiveDailyReturnPct =
    allHaveShares && prevEurValue !== null && prevEurValue > 0 && dailyDeltaEur !== null
      ? (dailyDeltaEur / prevEurValue) * 100
      : modelDailyReturnPct;

  const periodReturnPct = indexSeries[n - 1]! - 100;

  const totalContributedEur = entry.contributions.totalContributedEur;
  const totalGainEur =
    hasRealPositions && totalValueEur !== null && totalContributedEur > 0
      ? totalValueEur - totalContributedEur
      : null;
  const totalGainPct =
    totalGainEur !== null && totalContributedEur > 0
      ? (totalGainEur / totalContributedEur) * 100
      : null;

  const chartPoints: PortfolioChartPoint[] = [];
  for (let t = startIdx; t < n; t++) {
    const idxVal = indexSeries[t]!;
    chartPoints.push({
      date: dates[t]!,
      returnPct: idxVal - 100,
      indexValue: idxVal,
      eurValue: hasRealPositions ? eurSeries[t]! : null,
    });
  }

  let ocfWeightSum = 0;
  let ocfKnownWeight = 0;
  const funds: FundAnalytics[] = availableHoldings.map((holding, i) => {
    const def = holding.isin ? getFundByIsin(holding.isin) : undefined;
    const series = normalizedSeriesMap[holding.id]!;
    const navs = navsByIsin[holding.id]!;
    const baseNav = navs[startIdx]!;
    const latestNav = navs[n - 1]!;
    const prevNav = n >= 2 ? navs[n - 2]! : latestNav;
    const ocf = holding.ocf ?? def?.factsheet.ocf ?? null;

    const fundDailyReturnPct = prevNav > 0 ? (latestNav / prevNav - 1) * 100 : 0;
    const fundPeriodReturnPct = baseNav > 0 ? (latestNav / baseNav - 1) * 100 : 0;

    const rawLastDate =
      series.points.length > 0
        ? normalizeDateKey(series.points[series.points.length - 1]!.date)
        : lastNavDate;

    const valueEur = hasRealPositions ? holding.shares * latestNav : null;
    const baseValueEur = hasRealPositions ? holding.shares * baseNav : null;
    const periodDelta =
      valueEur !== null && baseValueEur !== null ? valueEur - baseValueEur : null;
    const realWeight =
      hasRealPositions && totalValueEur !== null && totalValueEur > 0 && valueEur !== null
        ? valueEur / totalValueEur
        : null;
    const weightDriftPct = realWeight !== null ? (realWeight - weights[i]!) * 100 : null;

    const terWeight = allHaveShares && realWeight !== null ? realWeight : weights[i]!;
    if (ocf !== null && Number.isFinite(ocf) && ocf >= 0) {
      ocfWeightSum += terWeight * ocf;
      ocfKnownWeight += terWeight;
    }

    const sparkline: FundSparklinePoint[] = [];
    for (let t = startIdx; t < n; t++) {
      const navVal = navs[t]!;
      sparkline.push({
        date: dates[t]!,
        returnPct: baseNav > 0 ? (navVal / baseNav - 1) * 100 : 0,
        nav: navVal,
      });
    }

    return {
      id: holding.id,
      symbol: holding.symbol,
      isin: holding.isin ?? def?.isin ?? null,
      shortName: holding.shortName || def?.shortName || holding.symbol,
      fullName: holding.name || def?.fullName || holding.symbol,
      category: holding.category || def?.category || "Activo",
      currency: series.nativeCurrency ?? holding.currency ?? "EUR",
      hasFactsheet: true,
      targetWeight: weights[i]!,
      realWeight,
      weightDriftPct,
      shares: holding.shares,
      ocf,
      latestNav,
      lastNavDate: rawLastDate,
      dailyReturnPct: fundDailyReturnPct,
      periodReturnPct: fundPeriodReturnPct,
      valueEur,
      periodDeltaEur: periodDelta,
      source: series.source,
      isStale: Boolean(series.isStale),
      sparkline,
    };
  });

  funds.sort((a, b) => {
    const wDiff = b.targetWeight - a.targetWeight;
    if (Math.abs(wDiff) > 1e-6) return wDiff;
    const sDiff = b.shares - a.shares;
    if (Math.abs(sDiff) > 1e-6) return sDiff;
    return a.shortName.localeCompare(b.shortName, "es");
  });

  const weightedOcf = ocfKnownWeight > 0 ? ocfWeightSum / ocfKnownWeight : null;
  const weightedOcfPartial = ocfKnownWeight > 0 && ocfKnownWeight < 0.999;

  return {
    range,
    lastNavDate,
    baseDate,
    weightedOcf,
    weightedOcfPartial,
    hasRealPositions,
    periodReturnPct,
    dailyReturnPct: effectiveDailyReturnPct,
    totalValueEur,
    periodDeltaEur,
    dailyDeltaEur,
    totalContributedEur,
    totalGainEur,
    totalGainPct,
    missingAssetIds,
    hiddenCount,
    ...(portfolioBreakdown ? { portfolioBreakdown } : {}),
    chartPoints,
    funds,
  };
}

/**
 * Downsamples a chart series evenly while preserving first and last indices.
 */
export function downsamplePoints<T>(points: readonly T[], maxPoints: number): T[] {
  if (points.length <= maxPoints || maxPoints < 4) return points.slice();
  const out: T[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.min(points.length - 1, Math.round(i * step));
    out.push(points[idx]!);
  }
  return out;
}

/**
 * Distributes a total EUR capital contribution across assets according to their
 * target weights and latest official EUR NAVs.
 */
export function distributeSharesByWeights<
  T extends { id?: string; symbol?: string; isin?: string | null; targetWeight: number; shares: number },
>(
  totalCapitalEur: number,
  funds: readonly T[],
  latestNavById: Readonly<Record<string, number>>,
): T[] {
  const safeCapital = Number.isFinite(totalCapitalEur) && totalCapitalEur > 0 ? totalCapitalEur : 0;
  if (safeCapital <= 0) {
    return funds.map((f) => ({ ...f, shares: 0 }));
  }
  const weightSum = funds.reduce((acc, f) => acc + Math.max(0, f.targetWeight), 0);
  if (weightSum <= 0) {
    return funds.map((f) => ({ ...f, shares: 0 }));
  }
  return funds.map((f) => {
    const normalizedWeight = Math.max(0, f.targetWeight) / weightSum;
    const allocatedEur = safeCapital * normalizedWeight;
    const nav =
      (f.id ? latestNavById[f.id] : undefined) ??
      (f.symbol ? latestNavById[f.symbol] : undefined) ??
      (f.isin ? latestNavById[f.isin] : undefined) ??
      0;
    const shares = nav > 0 ? Number((allocatedEur / nav).toFixed(6)) : 0;
    return { ...f, shares };
  });
}

export interface RangePointInput {
  returnPct: number;
  indexValue?: number;
  eurValue: number | null;
  navValue: number | null;
}

export interface RangeDeltaResult {
  returnPct: number;
  eurDelta: number | null;
  isPositive: boolean;
}

/**
 * Computes exact relative return (%) and EUR delta between two arbitrary points
 * selected by dragging on the chart (Google Finance style).
 */
export function computeRangeDelta(start: RangePointInput, end: RangePointInput): RangeDeltaResult {
  let returnPct = 0;
  if (start.navValue !== null && end.navValue !== null && start.navValue > 0) {
    returnPct = (end.navValue / start.navValue - 1) * 100;
  } else if (start.eurValue !== null && end.eurValue !== null && start.eurValue > 0) {
    returnPct = (end.eurValue / start.eurValue - 1) * 100;
  } else {
    const sIdx = start.indexValue ?? 100 + start.returnPct;
    const eIdx = end.indexValue ?? 100 + end.returnPct;
    returnPct = sIdx > 0 ? (eIdx / sIdx - 1) * 100 : 0;
  }

  const eurDelta =
    start.eurValue !== null && end.eurValue !== null ? end.eurValue - start.eurValue : null;

  return {
    returnPct,
    eurDelta,
    isPositive: returnPct >= -0.0005,
  };
}
