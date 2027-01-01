package com.vanguard.portfoliowidget.domain

import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sqrt

data class HorizonRiskMetrics(
    val horizon: String, // "1A" | "3A" | "5A" | "10A"
    val annualizedReturnPct: Double?,
    val volatilityPct: Double?,
    val sharpeRatio: Double?,
    val beta: Double?,
    val sampleDays: Int,
)

data class AnnualBarPoint(
    val year: Int,
    val returnPct: Double,
    val isPartialYear: Boolean = false,
)

data class ResolvedFactsheetView(
    val kind: String, // "fund" | "portfolio"
    val title: String,
    val subtitle: String,
    val metaLine: String,
    val sourceLabel: String,
    val coveragePct: Int,
    val asOfDate: String?,
    val ocf: Double?,
    val ocfPartial: Boolean,
    val pe: Double?,
    val pb: Double?,
    val roe: Double?,
    val dividendYield: Double?,
    val sri: Int?,
    val holdingsCount: Int?,
    val horizons: List<HorizonRiskMetrics>,
    val annualReturns: List<AnnualBarPoint>,
    val top10TotalPct: Double?,
    val topHoldings: List<NameWeight>,
    val sectors: List<NameWeight>,
    val markets: List<NameWeight>,
    val hasCustomOverride: Boolean,
)

private data class HorizonSpec(val key: String, val years: Long, val minDays: Long)

private val HORIZON_SPECS = listOf(
    HorizonSpec("1A", 1, 330),
    HorizonSpec("3A", 3, 1050),
    HorizonSpec("5A", 5, 1750),
    HorizonSpec("10A", 10, 3450),
)

private fun roundD(value: Double, decimals: Int): Double {
    var factor = 1.0
    repeat(decimals) { factor *= 10.0 }
    return round(value * factor) / factor
}

private val SECTOR_MAP: Map<String, String> = mapOf(
    "technology" to "Tecnologías de la información",
    "information technology" to "Tecnologías de la información",
    "tecnologías de la información" to "Tecnologías de la información",
    "healthcare" to "Sanidad",
    "health care" to "Sanidad",
    "sanidad" to "Sanidad",
    "financial services" to "Finanzas",
    "financials" to "Finanzas",
    "finanzas" to "Finanzas",
    "consumer cyclical" to "Consumo discrecional",
    "consumer discretionary" to "Consumo discrecional",
    "consumo discrecional" to "Consumo discrecional",
    "consumer defensive" to "Bienes de consumo básicos",
    "consumer staples" to "Bienes de consumo básicos",
    "bienes de consumo básicos" to "Bienes de consumo básicos",
    "communication services" to "Comunicaciones",
    "telecom" to "Comunicaciones",
    "comunicaciones" to "Comunicaciones",
    "industrials" to "Industriales",
    "industriales" to "Industriales",
    "basic materials" to "Materiales",
    "materials" to "Materiales",
    "materiales" to "Materiales",
    "energy" to "Energía",
    "energía" to "Energía",
    "utilities" to "Servicios públicos",
    "servicios públicos" to "Servicios públicos",
    "real estate" to "Inmobiliario",
    "inmobiliario" to "Inmobiliario",
)

private val REGION_MAP: Map<String, String> = mapOf(
    "united states" to "Estados Unidos",
    "estados unidos" to "Estados Unidos",
    "united kingdom" to "Reino Unido",
    "reino unido" to "Reino Unido",
    "japan" to "Japón",
    "japón" to "Japón",
    "eurozone" to "Zona Euro",
    "zona euro" to "Zona Euro",
    "europe - ex euro" to "Europa ex-Euro",
    "europe ex euro" to "Europa ex-Euro",
    "europe - emerging" to "Europa Emergente",
    "greater europe" to "Europa",
    "developed asia" to "Asia Desarrollada",
    "emerging asia" to "Asia Emergente",
    "asia pacific" to "Asia-Pacífico",
    "greater asia" to "Asia",
    "latin america" to "Latinoamérica",
    "canada" to "Canadá",
    "canadá" to "Canadá",
    "middle east" to "Oriente Medio",
    "africa" to "África",
    "áfrica" to "África",
    "australasia" to "Australia y Pacífico",
    "switzerland" to "Suiza",
    "france" to "Francia",
    "germany" to "Alemania",
    "netherlands" to "Países Bajos",
    "spain" to "España",
    "italy" to "Italia",
    "sweden" to "Suecia",
    "denmark" to "Dinamarca",
    "china" to "China",
    "taiwan" to "Taiwán",
    "india" to "India",
    "south korea" to "Corea del Sur",
    "brazil" to "Brasil",
    "australia" to "Australia",
)

private val TRAILING_TICKER_REGEX = Regex("""\s+[A-Z0-9.]{1,8}:[A-Z]{2,5}$""", RegexOption.IGNORE_CASE)
private val MULTI_SPACE_REGEX = Regex("""\s+""")
private val CORP_SUFFIX_REGEX = Regex("""\b(incorporated|corporation|corp|inc|limited|ltd|plc|sa|se|ag|nv|ab|co|class [ab])\b""")
private val LINE_SEMI_REGEX = Regex("""^(.+?)\s*[;\t|]+\s*([0-9]+(?:[.,][0-9]+)?)\s*%?$""")
private val LINE_GAP_REGEX = Regex("""^(.+?)\s{2,}([0-9]+(?:[.,][0-9]+)?)\s*%?$""")
private val LINE_PCT_REGEX = Regex("""^(.+?)\s+([0-9]+(?:[.,][0-9]+)?)\s*%$""")

object FactsheetAnalytics {

    fun normalizeSectorName(raw: String): String {
        val clean = raw.trim()
        return SECTOR_MAP[clean.lowercase()] ?: clean
    }

    fun normalizeRegionName(raw: String): String {
        val clean = raw.trim()
        return REGION_MAP[clean.lowercase()] ?: clean
    }

    fun cleanHoldingName(raw: String): String =
        raw.replace(TRAILING_TICKER_REGEX, "").replace(MULTI_SPACE_REGEX, " ").trim()

    fun canonicalHoldingKey(raw: String): String =
        cleanHoldingName(raw)
            .lowercase()
            .replace(".", "")
            .replace(",", "")
            .replace(CORP_SUFFIX_REGEX, "")
            .replace(MULTI_SPACE_REGEX, " ")
            .trim()

    private fun cleanSortedPoints(points: List<NavPoint>): List<NavPoint> {
        val map = sortedMapOf<String, Double>()
        for (p in points) {
            if (p.nav.isFinite() && p.nav > 0.0) {
                map[p.date.take(10)] = p.nav
            }
        }
        return map.map { (d, v) -> NavPoint(d, v) }
    }

    fun computeHorizonMetrics(
        rawPoints: List<NavPoint>,
        rawBenchmarkPoints: List<NavPoint>? = null,
        riskFreeRate: Double = DEFAULT_RISK_FREE_RATE,
    ): List<HorizonRiskMetrics> {
        val points = cleanSortedPoints(rawPoints)
        if (points.size < 2) {
            return HORIZON_SPECS.map {
                HorizonRiskMetrics(it.key, null, null, null, null, 0)
            }
        }

        val benchMap = sortedMapOf<String, Double>()
        if (rawBenchmarkPoints != null && rawBenchmarkPoints.size >= 2) {
            for (bp in cleanSortedPoints(rawBenchmarkPoints)) {
                benchMap[bp.date] = bp.nav
            }
        }
        val benchEntries = benchMap.entries.toList()
        val alignedBench = arrayOfNulls<Double>(points.size)
        if (benchEntries.isNotEmpty()) {
            var bIdx = 0
            var lastB: Double? = null
            for (i in points.indices) {
                val d = points[i].date
                while (bIdx < benchEntries.size && benchEntries[bIdx].key <= d) {
                    lastB = benchEntries[bIdx].value
                    bIdx++
                }
                alignedBench[i] = lastB
            }
        }

        val lastPt = points.last()
        val lastDate = LocalDate.parse(lastPt.date)

        return HORIZON_SPECS.map { spec ->
            val targetStr = lastDate.minusYears(spec.years).toString()
            var startIdx = 0
            var foundAnchor = false
            for (i in 0 until points.size - 1) {
                if (points[i].date <= targetStr) {
                    startIdx = i
                    foundAnchor = true
                } else {
                    break
                }
            }
            val startPt = points[startIdx]
            val startDate = LocalDate.parse(startPt.date)
            val elapsedDays = ChronoUnit.DAYS.between(startDate, lastDate).toDouble()
            val sampleDays = points.size - 1 - startIdx
            if ((!foundAnchor && elapsedDays < spec.minDays) || elapsedDays < spec.minDays || sampleDays < 120) {
                return@map HorizonRiskMetrics(spec.key, null, null, null, null, sampleDays)
            }

            val cagr = (lastPt.nav / startPt.nav).pow(365.25 / elapsedDays) - 1.0
            val returns = ArrayList<Double>(sampleDays)
            val pairedA = ArrayList<Double>(sampleDays)
            val pairedB = ArrayList<Double>(sampleDays)

            for (i in startIdx + 1 until points.size) {
                val prev = points[i - 1].nav
                val curr = points[i].nav
                if (prev <= 0.0 || curr <= 0.0) continue
                val rA = curr / prev - 1.0
                returns.add(rA)

                val bPrev = alignedBench[i - 1]
                val bCurr = alignedBench[i]
                if (bPrev != null && bCurr != null && bPrev > 0.0 && bCurr > 0.0) {
                    pairedA.add(rA)
                    pairedB.add(bCurr / bPrev - 1.0)
                }
            }

            val volatility = if (returns.size >= 60) {
                val mean = returns.average()
                val variance = returns.sumOf { (it - mean) * (it - mean) } / (returns.size - 1)
                sqrt(variance.coerceAtLeast(0.0)) * sqrt(252.0)
            } else null

            val sharpe = if (volatility != null && volatility > 1e-6) {
                (cagr - riskFreeRate) / volatility
            } else null

            val beta = if (pairedA.size >= 60) {
                val meanA = pairedA.average()
                val meanB = pairedB.average()
                var cov = 0.0
                var varB = 0.0
                for (i in pairedA.indices) {
                    val dB = pairedB[i] - meanB
                    cov += (pairedA[i] - meanA) * dB
                    varB += dB * dB
                }
                if (varB > 1e-10) cov / varB else null
            } else null

            HorizonRiskMetrics(
                horizon = spec.key,
                annualizedReturnPct = roundD(cagr * 100.0, 2),
                volatilityPct = volatility?.let { roundD(it * 100.0, 2) },
                sharpeRatio = sharpe?.let { roundD(it, 2) },
                beta = beta?.let { roundD(it, 2) },
                sampleDays = returns.size,
            )
        }
    }

    fun computeAnnualReturnsFromSeries(
        rawPoints: List<NavPoint>,
        fallbackCatalogAnnual: List<AnnualReturnPoint>? = null,
    ): List<AnnualBarPoint> {
        val points = cleanSortedPoints(rawPoints)
        val byYear = sortedMapOf<Int, MutableList<NavPoint>>()
        for (p in points) {
            val year = p.date.take(4).toIntOrNull() ?: continue
            byYear.getOrPut(year) { mutableListOf() }.add(p)
        }

        val computed = sortedMapOf<Int, AnnualBarPoint>()
        for ((year, list) in byYear) {
            val prev = byYear[year - 1]
            val startPt = prev?.lastOrNull() ?: list.first()
            val endPt = list.last()
            val isPartial = prev == null && list.size < 210
            if (list.size < 30 && prev == null) continue
            if (startPt.nav > 0.0 && endPt.nav > 0.0) {
                computed[year] = AnnualBarPoint(
                    year = year,
                    returnPct = roundD((endPt.nav / startPt.nav - 1.0) * 100.0, 2),
                    isPartialYear = isPartial,
                )
            }
        }

        if (fallbackCatalogAnnual != null) {
            for (item in fallbackCatalogAnnual) {
                val existing = computed[item.year]
                if (existing == null || existing.isPartialYear) {
                    computed[item.year] = AnnualBarPoint(item.year, item.fundPct, false)
                }
            }
        }

        return computed.values.toList().takeLast(10)
    }

    fun parseManualWeightsText(raw: String): List<NameWeight> {
        val out = mutableListOf<NameWeight>()
        for (line in raw.lines()) {
            val trimmed = line.trim()
            if (trimmed.isEmpty()) continue
            val m = LINE_SEMI_REGEX.matchEntire(trimmed)
                ?: LINE_GAP_REGEX.matchEntire(trimmed)
                ?: LINE_PCT_REGEX.matchEntire(trimmed)
                ?: continue
            val name = m.groupValues[1].trim()
            val value = m.groupValues[2].replace(",", ".").toDoubleOrNull() ?: continue
            if (name.isNotEmpty() && value.isFinite() && value > 0.0 && value <= 100.0) {
                out.add(NameWeight(name, roundD(value, 2)))
            }
        }
        return out.sortedByDescending { it.weightPct }.take(15)
    }

    fun formatManualWeightsText(items: List<NameWeight>): String =
        items.joinToString("\n") { i ->
            val fmt = if (abs(i.weightPct - round(i.weightPct)) < 0.01) {
                i.weightPct.toInt().toString()
            } else {
                String.format(java.util.Locale.forLanguageTag("es-ES"), "%.2f", i.weightPct).trimEnd('0').trimEnd(',')
            }
            "${i.name}; $fmt"
        }

    private data class WeightedBucket(
        val items: List<NameWeight>,
        val weight: Double,
        val normalizeFn: (String) -> String,
        val keyFn: ((String) -> String)? = null,
    )

    private fun mergeWeightedList(buckets: List<WeightedBucket>, limit: Int = 10): List<NameWeight> {
        val totalW = buckets.sumOf { it.weight }
        if (totalW <= 0.0) return emptyList()
        val acc = LinkedHashMap<String, Pair<String, Double>>()
        for (b in buckets) {
            val wNorm = b.weight / totalW
            for (item in b.items) {
                if (!item.weightPct.isFinite() || item.weightPct <= 0.0) continue
                val displayName = b.normalizeFn(item.name)
                val key = b.keyFn?.invoke(displayName) ?: displayName.lowercase()
                if (key.isEmpty()) continue
                val prev = acc[key]
                if (prev != null) {
                    val bestName = if (displayName.length < prev.first.length && displayName.length >= 4) {
                        displayName
                    } else {
                        prev.first
                    }
                    acc[key] = bestName to (prev.second + item.weightPct * wNorm)
                } else {
                    acc[key] = displayName to (item.weightPct * wNorm)
                }
            }
        }
        return acc.values
            .sortedByDescending { it.second }
            .take(limit)
            .map { NameWeight(it.first, roundD(it.second, 1)) }
    }

    private data class RawFactsheet(
        val sourceLabel: String,
        val asOfDate: String?,
        val top10TotalPct: Double?,
        val topHoldings: List<NameWeight>,
        val sectors: List<NameWeight>,
        val markets: List<NameWeight>,
        val pe: Double?,
        val pb: Double?,
        val roe: Double?,
        val dividendYield: Double?,
        val sri: Int?,
        val holdingsCount: Int?,
        val hasData: Boolean,
        val hasCustomOverride: Boolean,
    )

    private fun resolveHoldingRawFactsheet(
        holding: AssetHoldingConfig,
        external: ExternalHoldingsData?,
    ): RawFactsheet {
        val def = FundCatalog.getByIsin(holding.isin)
        val custom = holding.customFactsheet

        if (custom != null && (custom.topHoldings.isNotEmpty() || custom.sectors.isNotEmpty() || custom.markets.isNotEmpty())) {
            val top10 = custom.top10TotalPct ?: custom.topHoldings.take(10).takeIf { it.isNotEmpty() }
                ?.sumOf { it.weightPct }?.let { roundD(it, 1) }
            return RawFactsheet(
                sourceLabel = "Datos manuales",
                asOfDate = custom.asOfDate,
                top10TotalPct = top10,
                topHoldings = custom.topHoldings.take(10),
                sectors = custom.sectors.map { it.copy(name = normalizeSectorName(it.name)) },
                markets = custom.markets.map { it.copy(name = normalizeRegionName(it.name)) },
                pe = custom.pe ?: def?.factsheet?.pe,
                pb = def?.factsheet?.pb,
                roe = def?.factsheet?.roe,
                dividendYield = custom.dividendYield ?: def?.factsheet?.dividendYield,
                sri = custom.sri ?: def?.factsheet?.sri,
                holdingsCount = def?.factsheet?.holdingsCount,
                hasData = true,
                hasCustomOverride = true,
            )
        }

        if (def != null) {
            return RawFactsheet(
                sourceLabel = "Vanguard oficial",
                asOfDate = def.factsheet.asOfDate,
                top10TotalPct = def.factsheet.top10TotalPct,
                topHoldings = def.factsheet.topHoldings.take(10),
                sectors = def.factsheet.sectors.map { it.copy(name = normalizeSectorName(it.name)) },
                markets = def.factsheet.markets.map { it.copy(name = normalizeRegionName(it.name)) },
                pe = def.factsheet.pe,
                pb = def.factsheet.pb,
                roe = def.factsheet.roe,
                dividendYield = def.factsheet.dividendYield,
                sri = def.factsheet.sri,
                holdingsCount = def.factsheet.holdingsCount,
                hasData = true,
                hasCustomOverride = false,
            )
        }

        if (external != null && (external.topHoldings.isNotEmpty() || external.sectors.isNotEmpty() || external.markets.isNotEmpty())) {
            val top10 = external.top10TotalPct ?: external.topHoldings.take(10).takeIf { it.isNotEmpty() }
                ?.sumOf { it.weightPct }?.let { roundD(it, 1) }
            return RawFactsheet(
                sourceLabel = "Financial Times",
                asOfDate = external.asOfDate,
                top10TotalPct = top10,
                topHoldings = external.topHoldings.take(10).map { it.copy(name = cleanHoldingName(it.name)) },
                sectors = external.sectors.map { it.copy(name = normalizeSectorName(it.name)) },
                markets = external.markets.map { it.copy(name = normalizeRegionName(it.name)) },
                pe = null,
                pb = null,
                roe = null,
                dividendYield = null,
                sri = null,
                holdingsCount = null,
                hasData = true,
                hasCustomOverride = false,
            )
        }

        return RawFactsheet(
            sourceLabel = "Sin holdings (solo histórico)",
            asOfDate = null,
            top10TotalPct = null,
            topHoldings = emptyList(),
            sectors = emptyList(),
            markets = emptyList(),
            pe = null,
            pb = null,
            roe = null,
            dividendYield = null,
            sri = null,
            holdingsCount = null,
            hasData = false,
            hasCustomOverride = false,
        )
    }

    fun buildFundFactsheetView(
        holding: AssetHoldingConfig,
        seriesMap: Map<String, FundNavSeries>,
        externalHoldings: ExternalHoldingsData? = null,
    ): ResolvedFactsheetView {
        val def = FundCatalog.getByIsin(holding.isin)
        val series = PortfolioAnalytics.findSeriesForHolding(seriesMap, holding)
        val bench = seriesMap[BENCHMARK_SERIES_KEY]
        val raw = resolveHoldingRawFactsheet(holding, externalHoldings)
        val horizons = computeHorizonMetrics(series?.points.orEmpty(), bench?.points)
        val annualReturns = computeAnnualReturnsFromSeries(
            series?.points.orEmpty(),
            def?.factsheet?.annualReturns,
        )
        val subtitle = listOfNotNull(holding.category.takeIf { it.isNotBlank() }, holding.isin ?: holding.symbol)
            .joinToString(" · ")
        val fullName = holding.name.ifBlank { def?.fullName ?: holding.symbol }
        val dateSuffix = raw.asOfDate?.let { " ($it)" }.orEmpty()
        return ResolvedFactsheetView(
            kind = "fund",
            title = holding.shortName.ifBlank { def?.shortName ?: holding.symbol },
            subtitle = subtitle,
            metaLine = "$fullName · ${raw.sourceLabel}$dateSuffix",
            sourceLabel = raw.sourceLabel,
            coveragePct = if (raw.hasData) 100 else 0,
            asOfDate = raw.asOfDate,
            ocf = holding.ocf ?: def?.factsheet?.ocf,
            ocfPartial = false,
            pe = raw.pe,
            pb = raw.pb,
            roe = raw.roe,
            dividendYield = raw.dividendYield,
            sri = raw.sri,
            holdingsCount = raw.holdingsCount,
            horizons = horizons,
            annualReturns = annualReturns,
            top10TotalPct = raw.top10TotalPct,
            topHoldings = raw.topHoldings,
            sectors = raw.sectors.take(8),
            markets = raw.markets.take(8),
            hasCustomOverride = raw.hasCustomOverride,
        )
    }

    private fun buildWeightedPortfolioPoints(
        holdings: List<AssetHoldingConfig>,
        weights: List<Double>,
        seriesMap: Map<String, FundNavSeries>,
    ): List<NavPoint> {
        val avail = mutableListOf<Triple<String, Double, FundNavSeries>>()
        for (i in holdings.indices) {
            val s = PortfolioAnalytics.findSeriesForHolding(seriesMap, holdings[i])
            if (s != null && s.points.size >= 2) {
                avail.add(Triple(holdings[i].id, weights[i], s))
            }
        }
        if (avail.isEmpty()) return emptyList()
        val totalW = avail.sumOf { it.second }.takeIf { it > 0.0 } ?: 1.0
        val localMap = avail.associate { it.first to it.third }
        val aligned = runCatching {
            PortfolioAnalytics.alignSeriesLOCF(localMap, avail.map { it.first })
        }.getOrNull() ?: return emptyList()
        if (aligned.dates.size < 2) return emptyList()

        val out = ArrayList<NavPoint>(aligned.dates.size)
        var idx = 100.0
        out.add(NavPoint(aligned.dates[0], idx))
        for (t in 1 until aligned.dates.size) {
            var dayRet = 0.0
            for ((id, w, _) in avail) {
                val arr = aligned.navsByKey[id] ?: continue
                dayRet += (w / totalW) * (arr[t] / arr[t - 1] - 1.0)
            }
            idx *= 1.0 + dayRet
            out.add(NavPoint(aligned.dates[t], idx))
        }
        return out
    }

    fun buildPortfolioFactsheetView(
        title: String,
        entry: PortfolioEntry,
        analytics: PortfolioSummaryAnalytics?,
        seriesMap: Map<String, FundNavSeries>,
        externalHoldingsById: Map<String, ExternalHoldingsData>,
    ): ResolvedFactsheetView {
        val nonZero = entry.funds.filter { it.targetWeight > 0.0 || it.shares > 0.0 }
        val active = nonZero.ifEmpty { entry.funds }
        val allHaveShares = active.isNotEmpty() && active.all { it.shares > 0.0 }

        var latestTotalEur = 0.0
        val liveValues = active.map { h ->
            val last = PortfolioAnalytics.findSeriesForHolding(seriesMap, h)?.points?.lastOrNull()?.nav ?: 0.0
            val v = h.shares * last
            latestTotalEur += v
            v
        }
        val wSum = active.sumOf { it.targetWeight.coerceAtLeast(0.0) }.takeIf { it > 0.0 } ?: 1.0
        val weights = active.mapIndexed { i, h ->
            if (allHaveShares && latestTotalEur > 0.0) liveValues[i] / latestTotalEur
            else h.targetWeight.coerceAtLeast(0.0) / wSum
        }

        val compositePts = buildWeightedPortfolioPoints(active, weights, seriesMap)
        val bench = seriesMap[BENCHMARK_SERIES_KEY]
        val horizons = computeHorizonMetrics(compositePts, bench?.points)

        val annualByYear = mutableMapOf<Int, Pair<Double, Double>>()
        active.forEachIndexed { i, h ->
            val def = FundCatalog.getByIsin(h.isin)
            val s = PortfolioAnalytics.findSeriesForHolding(seriesMap, h)
            val ann = computeAnnualReturnsFromSeries(s?.points.orEmpty(), def?.factsheet?.annualReturns)
            for (pt in ann) {
                val prev = annualByYear[pt.year] ?: (0.0 to 0.0)
                annualByYear[pt.year] = (prev.first + pt.returnPct * weights[i]) to (prev.second + weights[i])
            }
        }
        val fallbackAnnual = annualByYear
            .filter { it.value.second >= 0.5 }
            .map { (year, pair) -> AnnualReturnPoint(year, roundD(pair.first / pair.second, 2), 0.0) }
        val annualReturns = computeAnnualReturnsFromSeries(compositePts, fallbackAnnual)

        val holdingBuckets = mutableListOf<WeightedBucket>()
        val sectorBuckets = mutableListOf<WeightedBucket>()
        val marketBuckets = mutableListOf<WeightedBucket>()
        var coveredW = 0.0
        var peSum = 0.0; var peW = 0.0
        var pbSum = 0.0; var pbW = 0.0
        var roeSum = 0.0; var roeW = 0.0
        var divSum = 0.0; var divW = 0.0
        var sriSum = 0.0; var sriW = 0.0
        var holdingsCount = 0; var hasCount = false

        active.forEachIndexed { i, h ->
            val w = weights[i]
            val ext = externalHoldingsById[h.id] ?: externalHoldingsById[h.symbol]
            val raw = resolveHoldingRawFactsheet(h, ext)
            if (raw.hasData) {
                coveredW += w
                if (raw.topHoldings.isNotEmpty()) {
                    holdingBuckets.add(WeightedBucket(raw.topHoldings, w, ::cleanHoldingName, ::canonicalHoldingKey))
                }
                if (raw.sectors.isNotEmpty()) {
                    sectorBuckets.add(WeightedBucket(raw.sectors, w, ::normalizeSectorName))
                }
                if (raw.markets.isNotEmpty()) {
                    marketBuckets.add(WeightedBucket(raw.markets, w, ::normalizeRegionName))
                }
            }
            raw.pe?.let { peSum += it * w; peW += w }
            raw.pb?.let { pbSum += it * w; pbW += w }
            raw.roe?.let { roeSum += it * w; roeW += w }
            raw.dividendYield?.let { divSum += it * w; divW += w }
            raw.sri?.let { sriSum += it * w; sriW += w }
            raw.holdingsCount?.let { holdingsCount += it; hasCount = true }
        }

        val topHoldings = mergeWeightedList(holdingBuckets, 10)
        val sectors = mergeWeightedList(sectorBuckets, 8)
        val markets = mergeWeightedList(marketBuckets, 8)
        val top10Total = topHoldings.takeIf { it.isNotEmpty() }?.sumOf { it.weightPct }?.let { roundD(it, 1) }
        val coveragePct = (coveredW.coerceAtMost(1.0) * 100.0).toInt()

        return ResolvedFactsheetView(
            kind = "portfolio",
            title = title,
            subtitle = "Ficha ponderada · ${active.size} fondo(s)",
            metaLine = "Agregado por ${if (allHaveShares) "peso real en €" else "peso objetivo"} · Cobertura holdings: $coveragePct%",
            sourceLabel = "Cartera ponderada",
            coveragePct = coveragePct,
            asOfDate = analytics?.lastNavDate,
            ocf = analytics?.weightedOcf,
            ocfPartial = analytics?.weightedOcfPartial == true,
            pe = if (peW > 0.0) roundD(peSum / peW, 1) else null,
            pb = if (pbW > 0.0) roundD(pbSum / pbW, 1) else null,
            roe = if (roeW > 0.0) roundD(roeSum / roeW, 1) else null,
            dividendYield = if (divW > 0.0) roundD(divSum / divW, 1) else null,
            sri = if (sriW > 0.0) round(sriSum / sriW).toInt() else null,
            holdingsCount = if (hasCount) holdingsCount else null,
            horizons = horizons,
            annualReturns = annualReturns,
            top10TotalPct = top10Total,
            topHoldings = topHoldings,
            sectors = sectors,
            markets = markets,
            hasCustomOverride = false,
        )
    }
}
