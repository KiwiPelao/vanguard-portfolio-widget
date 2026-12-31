import { getFundByIsin } from "./funds.ts";
import type { FundHoldingConfig, PortfolioConfigV1, TimeRange } from "./schema.ts";

export interface NavPoint {
  date: string; // YYYY-MM-DD
  nav: number;
}

export interface FundNavSeries {
  isin: string;
  source: string;
  symbol?: string;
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
  isin: string;
  shortName: string;
  fullName: string;
  category: string;
  targetWeight: number;
  realWeight: number | null;
  weightDriftPct: number | null; // real% - target%
  shares: number;
  ocf: number;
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
  weightedOcf: number;
  hasRealPositions: boolean;
  periodReturnPct: number;
  dailyReturnPct: number;
  totalValueEur: number | null;
  periodDeltaEur: number | null;
  dailyDeltaEur: number | null;
  totalContributedEur: number;
  totalGainEur: number | null;
  totalGainPct: number | null;
  chartPoints: PortfolioChartPoint[];
  funds: FundAnalytics[];
}

function normalizeDateKey(raw: string): string {
  return raw.slice(0, 10);
}

/**
 * Aligns daily NAV series across all requested ISINs using LOCF
 * (Last Observation Carried Forward) starting from the latest first
 * observation among all funds so every series has a valid price on every date.
 */
export function alignSeriesLOCF(
  seriesMap: NavSeriesMap,
  isins: readonly string[],
): AlignedNavMatrix {
  const cleanedByIsin: Record<string, Map<string, number>> = {};
  const allDatesSet = new Set<string>();
  let commonStartDate = "";

  for (const isin of isins) {
    const series = seriesMap[isin];
    if (!series || series.points.length === 0) {
      throw new Error(`Faltan datos NAV para el fondo ${isin}.`);
    }
    const map = new Map<string, number>();
    for (const pt of series.points) {
      if (Number.isFinite(pt.nav) && pt.nav > 0) {
        const key = normalizeDateKey(pt.date);
        map.set(key, pt.nav);
      }
    }
    const sortedKeys = Array.from(map.keys()).sort();
    if (sortedKeys.length === 0) {
      throw new Error(`Serie NAV vacía o inválida para ${isin}.`);
    }
    const firstDate = sortedKeys[0]!;
    if (commonStartDate === "" || firstDate > commonStartDate) {
      commonStartDate = firstDate;
    }
    cleanedByIsin[isin] = map;
    for (const d of sortedKeys) {
      allDatesSet.add(d);
    }
  }

  const dates = Array.from(allDatesSet)
    .filter((d) => d >= commonStartDate)
    .sort();

  const navsByIsin: Record<string, number[]> = {};
  for (const isin of isins) {
    const map = cleanedByIsin[isin]!;
    const out: number[] = [];
    let lastKnown: number | undefined;

    // Seed lastKnown with the most recent NAV on or before commonStartDate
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
        throw new Error(`No hay observación previa para ${isin} en ${d}.`);
      }
      out.push(lastKnown);
    }
    navsByIsin[isin] = out;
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

/**
 * Computes full portfolio + per-fund analytics for the active timeframe.
 */
export function computePortfolioAnalytics(
  seriesMap: NavSeriesMap,
  config: PortfolioConfigV1,
  range: TimeRange,
): PortfolioSummaryAnalytics {
  const holdings = config.funds;
  const isins = holdings.map((h) => h.isin);
  const weightSum = holdings.reduce((acc, h) => acc + h.targetWeight, 0) || 1;
  const weights = holdings.map((h) => h.targetWeight / weightSum);

  const aligned = alignSeriesLOCF(seriesMap, isins);
  const { dates, navsByIsin } = aligned;
  const n = dates.length;
  const startIdx = resolveRangeStartIndex(dates, range);
  const baseDate = dates[startIdx]!;
  const lastNavDate = dates[n - 1]!;

  // Daily weighted model portfolio index (base 100 at startIdx)
  const indexSeries: number[] = new Array(n).fill(100);
  for (let t = startIdx + 1; t < n; t++) {
    let weightedDailyReturn = 0;
    for (let i = 0; i < isins.length; i++) {
      const arr = navsByIsin[isins[i]!]!;
      const prev = arr[t - 1]!;
      const curr = arr[t]!;
      weightedDailyReturn += weights[i]! * (curr / prev - 1);
    }
    indexSeries[t] = indexSeries[t - 1]! * (1 + weightedDailyReturn);
  }

  // Last-close 1D return for model portfolio
  let modelDailyReturnPct = 0;
  if (n >= 2) {
    for (let i = 0; i < isins.length; i++) {
      const arr = navsByIsin[isins[i]!]!;
      const prev = arr[n - 2]!;
      const curr = arr[n - 1]!;
      modelDailyReturnPct += weights[i]! * (curr / prev - 1) * 100;
    }
  }

  const hasRealPositions = holdings.some((h) => h.shares > 0);
  const eurSeries: number[] = hasRealPositions ? new Array(n).fill(0) : [];
  if (hasRealPositions) {
    for (let t = 0; t < n; t++) {
      let sum = 0;
      for (let i = 0; i < isins.length; i++) {
        sum += holdings[i]!.shares * navsByIsin[isins[i]!]![t]!;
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

  // Use real holding-weighted return for daily pill when shares exist & base > 0
  const effectiveDailyReturnPct =
    hasRealPositions && prevEurValue !== null && prevEurValue > 0 && dailyDeltaEur !== null
      ? (dailyDeltaEur / prevEurValue) * 100
      : modelDailyReturnPct;

  const periodReturnPct = indexSeries[n - 1]! - 100;

  const totalContributedEur = config.contributions.totalContributedEur;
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

  let weightedOcf = 0;
  const funds: FundAnalytics[] = holdings.map((holding, i) => {
    const def = getFundByIsin(holding.isin);
    const series = seriesMap[holding.isin]!;
    const navs = navsByIsin[holding.isin]!;
    const baseNav = navs[startIdx]!;
    const latestNav = navs[n - 1]!;
    const prevNav = n >= 2 ? navs[n - 2]! : latestNav;
    const ocf = def?.factsheet.ocf ?? 0;
    weightedOcf += weights[i]! * ocf;

    const fundDailyReturnPct = prevNav > 0 ? (latestNav / prevNav - 1) * 100 : 0;
    const fundPeriodReturnPct = baseNav > 0 ? (latestNav / baseNav - 1) * 100 : 0;

    // Raw last date reported by the fund itself (before LOCF)
    const rawLastDate = series.points.length > 0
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
    const weightDriftPct =
      realWeight !== null ? (realWeight - weights[i]!) * 100 : null;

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
      isin: holding.isin,
      shortName: def?.shortName ?? holding.isin,
      fullName: def?.fullName ?? holding.isin,
      category: def?.category ?? "Fondo Indexado",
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

  return {
    range,
    lastNavDate,
    baseDate,
    weightedOcf,
    hasRealPositions,
    periodReturnPct,
    dailyReturnPct: effectiveDailyReturnPct,
    totalValueEur,
    periodDeltaEur,
    dailyDeltaEur,
    totalContributedEur,
    totalGainEur,
    totalGainPct,
    chartPoints,
    funds,
  };
}

/**
 * Downsamples a chart series evenly while preserving first, last, min, and max indices.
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
 * Distributes a total EUR capital contribution across funds according to their
 * target weights and latest official EUR NAVs.
 */
export function distributeSharesByWeights(
  totalCapitalEur: number,
  funds: readonly FundHoldingConfig[],
  latestNavByIsin: Readonly<Record<string, number>>,
): FundHoldingConfig[] {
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
    const nav = latestNavByIsin[f.isin] ?? 0;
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

