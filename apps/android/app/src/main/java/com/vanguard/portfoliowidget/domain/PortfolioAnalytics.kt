package com.vanguard.portfoliowidget.domain

import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.round

data class PortfolioChartPoint(
    val date: String,
    val returnPct: Double,
    val indexValue: Double,
    val eurValue: Double?,
)

data class FundSparklinePoint(
    val date: String,
    val returnPct: Double,
    val nav: Double,
)

data class FundAnalytics(
    val id: String,
    val symbol: String,
    val isin: String?,
    val shortName: String,
    val fullName: String,
    val category: String,
    val currency: String,
    val hasFactsheet: Boolean,
    val targetWeight: Double,
    val realWeight: Double?,
    val weightDriftPct: Double?,
    val shares: Double,
    val ocf: Double?,
    val latestNav: Double,
    val lastNavDate: String,
    val dailyReturnPct: Double,
    val periodReturnPct: Double,
    val valueEur: Double?,
    val periodDeltaEur: Double?,
    val source: String,
    val isStale: Boolean,
    val sparkline: List<FundSparklinePoint>,
)

data class PortfolioSummaryAnalytics(
    val range: String,
    val lastNavDate: String,
    val baseDate: String,
    val weightedOcf: Double?,
    val weightedOcfPartial: Boolean = false,
    val hasRealPositions: Boolean,
    val periodReturnPct: Double,
    val dailyReturnPct: Double,
    val totalValueEur: Double?,
    val periodDeltaEur: Double?,
    val dailyDeltaEur: Double?,
    val totalContributedEur: Double,
    val totalGainEur: Double?,
    val totalGainPct: Double?,
    val missingAssetIds: List<String>,
    val hiddenCount: Int,
    val portfolioBreakdown: List<PortfolioWeightShare> = emptyList(),
    val chartPoints: List<PortfolioChartPoint>,
    val funds: List<FundAnalytics>,
)

data class AlignedNavMatrix(
    val dates: List<String>,
    val navsByKey: Map<String, List<Double>>,
)

data class RangePointInput(
    val returnPct: Double,
    val indexValue: Double? = null,
    val eurValue: Double? = null,
    val navValue: Double? = null,
)

data class RangeDeltaResult(
    val returnPct: Double,
    val eurDelta: Double?,
    val isPositive: Boolean,
)

private fun roundDecimals(value: Double, decimals: Int): Double {
    var factor = 1.0
    repeat(decimals) { factor *= 10.0 }
    return round(value * factor) / factor
}

object PortfolioAnalytics {

    fun normalizeWeights(funds: List<AssetHoldingConfig>): List<AssetHoldingConfig> {
        if (funds.isEmpty()) return emptyList()
        val sum = funds.sumOf { it.targetWeight.coerceAtLeast(0.0) }
        return if (sum <= 0.0) {
            val eq = roundDecimals(1.0 / funds.size, 6)
            funds.map { it.copy(targetWeight = eq) }
        } else {
            funds.map { it.copy(targetWeight = roundDecimals(it.targetWeight.coerceAtLeast(0.0) / sum, 6)) }
        }
    }

    fun sortHoldingsByWeight(funds: List<AssetHoldingConfig>): List<AssetHoldingConfig> =
        funds.sortedWith(
            compareByDescending<AssetHoldingConfig> { it.targetWeight }
                .thenByDescending { it.shares }
                .thenBy { it.shortName.lowercase() },
        )

    fun resolveEffectivePortfolio(
        config: PortfolioConfigV2,
        targetId: String? = null,
        seriesMap: Map<String, FundNavSeries>? = null,
    ): EffectivePortfolio {
        val id = targetId ?: config.activePortfolioId
        if (id == ALL_PORTFOLIOS_ID && config.portfolios.size > 1) {
            val totalContributed = config.portfolios.sumOf { it.contributions.totalContributedEur.coerceAtLeast(0.0) }

            val liveValues = config.portfolios.map { p ->
                if (seriesMap == null || seriesMap.isEmpty()) return@map null
                var sum = 0.0
                var hasAny = false
                for (h in p.funds) {
                    if (h.shares > 0.0) {
                        val lastNav = findSeriesForHolding(seriesMap, h)?.points?.lastOrNull()?.nav
                        if (lastNav != null && lastNav.isFinite() && lastNav > 0.0) {
                            sum += h.shares * lastNav
                            hasAny = true
                        }
                    }
                }
                if (hasAny && sum > 0.0) sum else null
            }

            val rawBases = config.portfolios.mapIndexed { idx, p ->
                liveValues[idx] ?: p.contributions.totalContributedEur.coerceAtLeast(0.0)
            }
            val totalBasis = rawBases.sum()
            val portfolioWeights = config.portfolios.mapIndexed { idx, _ ->
                if (totalBasis > 0.0) {
                    rawBases[idx] / totalBasis
                } else {
                    1.0 / config.portfolios.size
                }
            }
            val breakdown = config.portfolios.mapIndexed { idx, p ->
                PortfolioWeightShare(
                    id = p.id,
                    name = p.name,
                    weightRatio = portfolioWeights[idx],
                    valueEur = liveValues[idx] ?: p.contributions.totalContributedEur.takeIf { it > 0.0 },
                )
            }

            val bySymbol = LinkedHashMap<String, AssetHoldingConfig>()
            config.portfolios.forEachIndexed { pIdx, portfolio ->
                val pw = portfolioWeights[pIdx]
                val pSum = portfolio.funds.sumOf { it.targetWeight.coerceAtLeast(0.0) }.takeIf { it > 0.0 } ?: 1.0
                for (holding in portfolio.funds) {
                    val key = holding.symbol.uppercase()
                    val scaledW = (holding.targetWeight.coerceAtLeast(0.0) / pSum) * pw
                    val existing = bySymbol[key]
                    if (existing != null) {
                        bySymbol[key] = existing.copy(
                            targetWeight = existing.targetWeight + scaledW,
                            shares = roundDecimals(existing.shares + holding.shares, 6),
                            ocf = existing.ocf ?: holding.ocf,
                            customFactsheet = existing.customFactsheet ?: holding.customFactsheet,
                        )
                    } else {
                        bySymbol[key] = holding.copy(targetWeight = scaledW)
                    }
                }
            }
            return EffectivePortfolio(
                id = ALL_PORTFOLIOS_ID,
                name = "Todas las carteras",
                isConsolidated = true,
                portfolioCount = config.portfolios.size,
                portfolioBreakdown = breakdown,
                entry = PortfolioEntry(
                    id = ALL_PORTFOLIOS_ID,
                    name = "Todas las carteras",
                    currency = "EUR",
                    contributions = ContributionsConfig(roundDecimals(totalContributed, 2)),
                    funds = sortHoldingsByWeight(normalizeWeights(bySymbol.values.toList())),
                ),
            )
        }

        val found = config.portfolios.firstOrNull { it.id == id }
            ?: config.portfolios.firstOrNull { it.id == config.activePortfolioId }
            ?: config.portfolios.first()
        return EffectivePortfolio(
            id = found.id,
            name = found.name,
            isConsolidated = false,
            portfolioCount = config.portfolios.size,
            portfolioBreakdown = emptyList(),
            entry = found,
        )
    }

    fun findSeriesForHolding(
        seriesMap: Map<String, FundNavSeries>,
        holding: AssetHoldingConfig,
    ): FundNavSeries? =
        seriesMap[holding.id]
            ?: seriesMap[holding.symbol]
            ?: seriesMap[holding.symbol.uppercase()]
            ?: holding.isin?.let { seriesMap[it] }

    fun alignSeriesLOCF(
        seriesMap: Map<String, FundNavSeries>,
        keys: List<String>,
    ): AlignedNavMatrix {
        val cleaned = mutableMapOf<String, Map<String, Double>>()
        val allDates = sortedSetOf<String>()
        var commonStart = ""

        for (key in keys) {
            val series = seriesMap[key] ?: throw IllegalArgumentException("Faltan datos NAV para $key.")
            val map = sortedMapOf<String, Double>()
            for (pt in series.points) {
                if (pt.nav.isFinite() && pt.nav > 0.0) {
                    map[pt.date.take(10)] = pt.nav
                }
            }
            require(map.isNotEmpty()) { "Serie NAV vacía para $key." }
            val firstDate = map.firstKey()
            if (commonStart.isEmpty() || firstDate > commonStart) {
                commonStart = firstDate
            }
            cleaned[key] = map
            allDates.addAll(map.keys)
        }

        val dates = allDates.filter { it >= commonStart }
        val navsByKey = mutableMapOf<String, List<Double>>()

        for (key in keys) {
            val map = cleaned[key]!!
            var lastKnown: Double? = null
            for ((d, v) in map) {
                if (d <= commonStart) {
                    lastKnown = v
                } else {
                    break
                }
            }
            val out = ArrayList<Double>(dates.size)
            for (d in dates) {
                val exact = map[d]
                if (exact != null) lastKnown = exact
                val resolved = lastKnown ?: throw IllegalStateException("Sin dato previo para $key en $d.")
                out.add(resolved)
            }
            navsByKey[key] = out
        }

        return AlignedNavMatrix(dates, navsByKey)
    }

    fun resolveRangeStartIndex(alignedDates: List<String>, range: String): Int {
        if (alignedDates.size <= 1) return 0
        val lastDate = LocalDate.parse(alignedDates.last().take(10))
        val targetDateStr = when (range) {
            "1S" -> lastDate.minusDays(7).toString()
            "1M" -> lastDate.minusMonths(1).toString()
            "3M" -> lastDate.minusMonths(3).toString()
            "YTD" -> "${lastDate.year - 1}-12-31"
            "1A" -> lastDate.minusYears(1).toString()
            "3A" -> lastDate.minusYears(3).toString()
            "5A" -> lastDate.minusYears(5).toString()
            else -> "${lastDate.year - 1}-12-31"
        }

        var anchorIdx = 0
        for (i in 0 until alignedDates.size - 1) {
            if (alignedDates[i] <= targetDateStr) {
                anchorIdx = i
            } else {
                break
            }
        }
        return anchorIdx
    }

    fun compute(
        seriesMap: Map<String, FundNavSeries>,
        config: PortfolioConfigV2,
        range: String,
        portfolioId: String? = null,
    ): PortfolioSummaryAnalytics {
        val eff = resolveEffectivePortfolio(config, portfolioId, seriesMap)
        return computeForEntry(seriesMap, eff.entry, range, eff.portfolioBreakdown)
    }

    fun computeForEntry(
        seriesMap: Map<String, FundNavSeries>,
        entry: PortfolioEntry,
        range: String,
        portfolioBreakdown: List<PortfolioWeightShare> = emptyList(),
    ): PortfolioSummaryAnalytics {
        val nonZero = entry.funds.filter { it.targetWeight > 0.0 || it.shares > 0.0 }
        val activePool = nonZero.ifEmpty { entry.funds }
        val hiddenCount = entry.funds.size - activePool.size

        val missingIds = mutableListOf<String>()
        val available = mutableListOf<AssetHoldingConfig>()
        val normalizedSeries = mutableMapOf<String, FundNavSeries>()

        for (h in activePool) {
            val s = findSeriesForHolding(seriesMap, h)
            if (s != null && s.points.isNotEmpty()) {
                available.add(h)
                normalizedSeries[h.id] = s
            } else {
                missingIds.add(h.id)
            }
        }
        require(available.isNotEmpty()) { "Faltan datos NAV para los activos de la cartera." }

        val keys = available.map { it.id }
        val wSum = available.sumOf { it.targetWeight.coerceAtLeast(0.0) }
        val weights = available.map {
            if (wSum > 0.0) it.targetWeight.coerceAtLeast(0.0) / wSum else 1.0 / available.size
        }

        val aligned = alignSeriesLOCF(normalizedSeries, keys)
        val dates = aligned.dates
        val n = dates.size
        val startIdx = resolveRangeStartIndex(dates, range)
        val baseDate = dates[startIdx]
        val lastNavDate = dates.last()

        val indexSeries = DoubleArray(n) { 100.0 }
        for (t in startIdx + 1 until n) {
            var dailyRet = 0.0
            for (i in keys.indices) {
                val arr = aligned.navsByKey[keys[i]]!!
                dailyRet += weights[i] * (arr[t] / arr[t - 1] - 1.0)
            }
            indexSeries[t] = indexSeries[t - 1] * (1.0 + dailyRet)
        }

        var modelDailyPct = 0.0
        if (n >= 2) {
            for (i in keys.indices) {
                val arr = aligned.navsByKey[keys[i]]!!
                modelDailyPct += weights[i] * (arr[n - 1] / arr[n - 2] - 1.0) * 100.0
            }
        }

        val hasRealPositions = available.any { it.shares > 0.0 }
        val allHaveShares = available.isNotEmpty() && available.all { it.shares > 0.0 }
        val eurSeries = if (hasRealPositions) {
            DoubleArray(n) { t ->
                var sum = 0.0
                for (i in keys.indices) {
                    sum += available[i].shares * aligned.navsByKey[keys[i]]!![t]
                }
                sum
            }
        } else null

        val totalValueEur = eurSeries?.get(n - 1)
        val baseEur = eurSeries?.get(startIdx)
        val prevEur = if (eurSeries != null && n >= 2) eurSeries[n - 2] else null
        val periodDeltaEur = if (totalValueEur != null && baseEur != null) totalValueEur - baseEur else null
        val dailyDeltaEur = if (totalValueEur != null && prevEur != null) totalValueEur - prevEur else null

        val effectiveDailyPct = if (allHaveShares && prevEur != null && prevEur > 0.0 && dailyDeltaEur != null) {
            (dailyDeltaEur / prevEur) * 100.0
        } else {
            modelDailyPct
        }

        val periodReturnPct = indexSeries[n - 1] - 100.0
        val totalContributed = entry.contributions.totalContributedEur
        val totalGainEur = if (hasRealPositions && totalValueEur != null && totalContributed > 0.0) {
            totalValueEur - totalContributed
        } else null
        val totalGainPct = if (totalGainEur != null && totalContributed > 0.0) {
            (totalGainEur / totalContributed) * 100.0
        } else null

        val chartPoints = (startIdx until n).map { t ->
            PortfolioChartPoint(
                date = dates[t],
                returnPct = indexSeries[t] - 100.0,
                indexValue = indexSeries[t],
                eurValue = eurSeries?.get(t),
            )
        }

        var ocfWSum = 0.0
        var ocfKnownW = 0.0
        val fundsUnsorted = available.mapIndexed { i, h ->
            val def = FundCatalog.getByIsin(h.isin)
            val s = normalizedSeries[h.id]!!
            val navs = aligned.navsByKey[h.id]!!
            val baseNav = navs[startIdx]
            val latestNav = navs[n - 1]
            val prevNav = if (n >= 2) navs[n - 2] else latestNav
            val ocf = h.ocf ?: def?.factsheet?.ocf

            val valEur = if (hasRealPositions) h.shares * latestNav else null
            val baseValEur = if (hasRealPositions) h.shares * baseNav else null
            val realWeight = if (valEur != null && totalValueEur != null && totalValueEur > 0.0) {
                valEur / totalValueEur
            } else null

            val terWeight = if (allHaveShares && realWeight != null) realWeight else weights[i]
            if (ocf != null && ocf.isFinite() && ocf >= 0.0) {
                ocfWSum += terWeight * ocf
                ocfKnownW += terWeight
            }

            val sparkline = (startIdx until n).map { t ->
                FundSparklinePoint(
                    date = dates[t],
                    returnPct = if (baseNav > 0.0) (navs[t] / baseNav - 1.0) * 100.0 else 0.0,
                    nav = navs[t],
                )
            }

            FundAnalytics(
                id = h.id,
                symbol = h.symbol,
                isin = h.isin ?: def?.isin,
                shortName = h.shortName.ifBlank { def?.shortName ?: h.symbol },
                fullName = h.name.ifBlank { def?.fullName ?: h.symbol },
                category = h.category.ifBlank { def?.category ?: "Activo" },
                currency = s.nativeCurrency ?: h.currency,
                hasFactsheet = true,
                targetWeight = weights[i],
                realWeight = realWeight,
                weightDriftPct = realWeight?.let { (it - weights[i]) * 100.0 },
                shares = h.shares,
                ocf = ocf,
                latestNav = latestNav,
                lastNavDate = s.points.lastOrNull()?.date?.take(10) ?: lastNavDate,
                dailyReturnPct = if (prevNav > 0.0) (latestNav / prevNav - 1.0) * 100.0 else 0.0,
                periodReturnPct = if (baseNav > 0.0) (latestNav / baseNav - 1.0) * 100.0 else 0.0,
                valueEur = valEur,
                periodDeltaEur = if (valEur != null && baseValEur != null) valEur - baseValEur else null,
                source = s.source,
                isStale = s.isStale,
                sparkline = sparkline,
            )
        }

        val funds = fundsUnsorted.sortedWith(
            compareByDescending<FundAnalytics> { it.targetWeight }
                .thenByDescending { it.shares }
                .thenBy { it.shortName.lowercase() },
        )

        return PortfolioSummaryAnalytics(
            range = range,
            lastNavDate = lastNavDate,
            baseDate = baseDate,
            weightedOcf = if (ocfKnownW > 0.0) ocfWSum / ocfKnownW else null,
            weightedOcfPartial = ocfKnownW > 0.0 && ocfKnownW < 0.999,
            hasRealPositions = hasRealPositions,
            periodReturnPct = periodReturnPct,
            dailyReturnPct = effectiveDailyPct,
            totalValueEur = totalValueEur,
            periodDeltaEur = periodDeltaEur,
            dailyDeltaEur = dailyDeltaEur,
            totalContributedEur = totalContributed,
            totalGainEur = totalGainEur,
            totalGainPct = totalGainPct,
            missingAssetIds = missingIds,
            hiddenCount = hiddenCount,
            portfolioBreakdown = portfolioBreakdown,
            chartPoints = chartPoints,
            funds = funds,
        )
    }

    fun distributeSharesByWeights(
        totalCapitalEur: Double,
        funds: List<AssetHoldingConfig>,
        latestNavById: Map<String, Double>,
    ): List<AssetHoldingConfig> {
        if (!totalCapitalEur.isFinite() || totalCapitalEur <= 0.0) {
            return funds.map { it.copy(shares = 0.0) }
        }
        val wSum = funds.sumOf { it.targetWeight.coerceAtLeast(0.0) }
        if (wSum <= 0.0) {
            return funds.map { it.copy(shares = 0.0) }
        }
        return funds.map { f ->
            val w = f.targetWeight.coerceAtLeast(0.0) / wSum
            val allocated = totalCapitalEur * w
            val nav = latestNavById[f.id] ?: latestNavById[f.symbol] ?: f.isin?.let { latestNavById[it] } ?: 0.0
            val shares = if (nav > 0.0) roundDecimals(allocated / nav, 6) else 0.0
            f.copy(shares = shares)
        }
    }

    fun computeRangeDelta(start: RangePointInput, end: RangePointInput): RangeDeltaResult {
        val returnPct = when {
            start.navValue != null && end.navValue != null && start.navValue > 0.0 ->
                (end.navValue / start.navValue - 1.0) * 100.0
            start.eurValue != null && end.eurValue != null && start.eurValue > 0.0 ->
                (end.eurValue / start.eurValue - 1.0) * 100.0
            else -> {
                val sIdx = start.indexValue ?: (100.0 + start.returnPct)
                val eIdx = end.indexValue ?: (100.0 + end.returnPct)
                if (sIdx > 0.0) (eIdx / sIdx - 1.0) * 100.0 else 0.0
            }
        }
        val eurDelta = if (start.eurValue != null && end.eurValue != null) {
            end.eurValue - start.eurValue
        } else null
        return RangeDeltaResult(
            returnPct = returnPct,
            eurDelta = eurDelta,
            isPositive = returnPct >= -0.0005,
        )
    }

    fun resolveConflict(local: PortfolioConfigV2, remote: PortfolioConfigV2): Pair<String, PortfolioConfigV2> {
        val localMs = runCatching { java.time.Instant.parse(local.updatedAt).toEpochMilli() }.getOrNull()
        val remoteMs = runCatching { java.time.Instant.parse(remote.updatedAt).toEpochMilli() }.getOrNull()
        return when {
            remoteMs != null && localMs != null && remoteMs > localMs -> "remote" to remote
            localMs == null && remoteMs != null -> "remote" to remote
            else -> "local" to local
        }
    }

    fun isPositive(value: Double): Boolean = value >= -0.0005
    fun isMeaningfullyZero(value: Double): Boolean = abs(value) <= 0.0005
}
