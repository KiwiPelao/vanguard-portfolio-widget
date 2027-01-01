package com.vanguard.portfoliowidget.data

import com.vanguard.portfoliowidget.domain.AppJson
import com.vanguard.portfoliowidget.domain.AssetFetchSpec
import com.vanguard.portfoliowidget.domain.AssetQuoteMeta
import com.vanguard.portfoliowidget.domain.AssetTerLookup
import com.vanguard.portfoliowidget.domain.BENCHMARK_SERIES_KEY
import com.vanguard.portfoliowidget.domain.ExternalHoldingsData
import com.vanguard.portfoliowidget.domain.FundCatalog
import com.vanguard.portfoliowidget.domain.FundNavSeries
import com.vanguard.portfoliowidget.domain.NameWeight
import com.vanguard.portfoliowidget.domain.NavCacheFile
import com.vanguard.portfoliowidget.domain.NavPoint
import com.vanguard.portfoliowidget.domain.YahooSearchHit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.round

data class NavFetchOutcome(
    val series: Map<String, FundNavSeries>,
    val fetchedAt: String,
    val origin: String, // "live" | "cache" | "snapshot"
    val warnings: List<String>,
)

object YahooFinanceClient {
    private const val BROWSER_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    private val ftPriceRegex = Regex("""Price \(EUR\)</span><span[^>]*>([0-9.,]+)""")
    private val ftDateRegex = Regex("""As of ([A-Za-z]{3} \d{1,2} \d{4})""")
    private val ftDateFormatter = DateTimeFormatter.ofPattern("MMM d yyyy", Locale.US)

    fun fxBaseCurrency(nativeCurrency: String): Pair<String, Double>? {
        val c = nativeCurrency.trim()
        if (c.equals("EUR", ignoreCase = true)) return null
        if (c == "GBp" || c == "GBX" || c == "gbp") return "GBP" to 0.01
        return c.uppercase(Locale.US) to 1.0
    }

    fun parseYahooChartWithCurrency(
        id: String,
        symbol: String,
        jsonBody: String,
    ): Pair<FundNavSeries, String> {
        val root = AppJson.parseToJsonElement(jsonBody).jsonObject
        val resultArr = root["chart"]?.jsonObject?.get("result") as? JsonArray
            ?: throw IllegalArgumentException("Respuesta Yahoo sin chart.result para $symbol")
        val result = resultArr.firstOrNull()?.jsonObject
            ?: throw IllegalArgumentException("Respuesta Yahoo vacía para $symbol")

        val currency = result["meta"]?.jsonObject?.get("currency")?.jsonPrimitive?.contentOrNull?.trim()
            ?.takeIf { it.isNotEmpty() } ?: "EUR"

        val timestamps = result["timestamp"]?.jsonArray
            ?: throw IllegalArgumentException("Sin timestamps para $symbol")
        val closes = result["indicators"]?.jsonObject
            ?.get("quote")?.jsonArray?.firstOrNull()?.jsonObject
            ?.get("close")?.jsonArray
            ?: throw IllegalArgumentException("Sin precios close para $symbol")

        val byDate = sortedMapOf<String, Double>()
        val count = minOf(timestamps.size, closes.size)
        for (i in 0 until count) {
            val ts = timestamps[i].jsonPrimitive.longOrNull ?: continue
            val close = closes[i].jsonPrimitive.doubleOrNull ?: continue
            if (close.isFinite() && close > 0.0) {
                val dateStr = Instant.ofEpochSecond(ts).atZone(ZoneOffset.UTC).toLocalDate().toString()
                val rounded = round(close * 10000.0) / 10000.0
                byDate[dateStr] = rounded
            }
        }
        require(byDate.isNotEmpty()) { "Serie NAV vacía para $symbol" }

        return FundNavSeries(
            isin = id,
            source = "yahoo",
            symbol = symbol,
            nativeCurrency = currency,
            isStale = false,
            points = byDate.map { (d, v) -> NavPoint(d, v) },
        ) to currency
    }

    fun convertSeriesToEur(
        series: FundNavSeries,
        nativeCurrency: String,
        fxSeries: FundNavSeries?,
    ): FundNavSeries {
        val (_, unitScale) = fxBaseCurrency(nativeCurrency)
            ?: return series.copy(nativeCurrency = "EUR")
        if (fxSeries == null || fxSeries.points.isEmpty()) {
            return series.copy(nativeCurrency = nativeCurrency)
        }
        val fxSorted = fxSeries.points.sortedBy { it.date }
        var fxIdx = 0
        var rate = fxSorted.first().nav
        val converted = series.points.map { pt ->
            while (fxIdx < fxSorted.size && fxSorted[fxIdx].date <= pt.date) {
                rate = fxSorted[fxIdx].nav
                fxIdx++
            }
            val eur = round(pt.nav * unitScale * rate * 10000.0) / 10000.0
            NavPoint(pt.date, eur)
        }
        return series.copy(points = converted, nativeCurrency = nativeCurrency)
    }

    fun parseYahooSearchJson(jsonBody: String): List<YahooSearchHit> {
        val root = AppJson.parseToJsonElement(jsonBody).jsonObject
        val quotes = root["quotes"] as? JsonArray ?: return emptyList()
        val allowedTypes = setOf("MUTUALFUND", "ETF", "EQUITY", "INDEX", "")
        return quotes.mapNotNull { el ->
            val obj = el.jsonObject
            val sym = obj["symbol"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            if (sym.isEmpty()) return@mapNotNull null
            val qType = obj["quoteType"]?.jsonPrimitive?.contentOrNull?.uppercase(Locale.US).orEmpty()
            if (qType !in allowedTypes) return@mapNotNull null
            val longName = obj["longname"]?.jsonPrimitive?.contentOrNull
                ?: obj["longName"]?.jsonPrimitive?.contentOrNull
                ?: ""
            val shortName = obj["shortname"]?.jsonPrimitive?.contentOrNull
                ?: obj["shortName"]?.jsonPrimitive?.contentOrNull
                ?: ""
            val exchange = obj["exchDisp"]?.jsonPrimitive?.contentOrNull
                ?: obj["exchange"]?.jsonPrimitive?.contentOrNull
                ?: ""
            val displayName = longName.trim().ifEmpty { shortName.trim().ifEmpty { sym } }
            val displayShort = if (shortName.isNotBlank() && shortName != sym) {
                shortName.trim()
            } else {
                displayName.take(24)
            }
            YahooSearchHit(
                symbol = sym,
                name = displayName,
                shortName = displayShort,
                quoteType = qType.ifEmpty { "ASSET" },
                exchange = exchange.trim(),
            )
        }
    }

    fun parseFtSummaryHtml(html: String): NavPoint {
        val priceMatch = ftPriceRegex.find(html)
            ?: throw IllegalArgumentException("No se encontró 'Price (EUR)' en FT.")
        val nav = priceMatch.groupValues[1].replace(",", "").toDoubleOrNull()
            ?: throw IllegalArgumentException("Precio FT inválido.")
        val dateStr = ftDateRegex.find(html)?.groupValues?.get(1)?.let { raw ->
            runCatching { LocalDate.parse(raw, ftDateFormatter).toString() }.getOrNull()
        } ?: LocalDate.now(ZoneOffset.UTC).toString()
        return NavPoint(date = dateStr, nav = nav)
    }

    private suspend fun getWithHosts(pathAndQuery: String, accept: String): String =
        withContext(Dispatchers.IO) {
            val hosts = listOf("query1.finance.yahoo.com", "query2.finance.yahoo.com")
            var lastErr: Exception? = null
            for (host in hosts) {
                val req = Request.Builder()
                    .url("https://$host$pathAndQuery")
                    .header("User-Agent", BROWSER_UA)
                    .header("Accept", accept)
                    .build()
                try {
                    client.newCall(req).execute().use { resp ->
                        if (resp.isSuccessful) {
                            return@withContext resp.body?.string().orEmpty()
                        }
                        lastErr = IllegalStateException("$host respondió HTTP ${resp.code}")
                    }
                } catch (e: Exception) {
                    lastErr = e
                }
            }
            throw lastErr ?: IllegalStateException("Sin respuesta de Yahoo Finance.")
        }

    private suspend fun fetchFtLatest(ftSymbol: String): NavPoint = withContext(Dispatchers.IO) {
        val encoded = URLEncoder.encode(ftSymbol, "UTF-8")
        val req = Request.Builder()
            .url("https://markets.ft.com/data/funds/tearsheet/summary?s=$encoded")
            .header("User-Agent", BROWSER_UA)
            .header("Accept", "text/html")
            .build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("FT HTTP ${resp.code}")
            parseFtSummaryHtml(resp.body?.string().orEmpty())
        }
    }

    suspend fun searchAssets(query: String): List<YahooSearchHit> {
        val trimmed = query.trim()
        if (trimmed.length < 2) return emptyList()
        val encoded = URLEncoder.encode(trimmed, "UTF-8")
        val body = getWithHosts("/v1/finance/search?q=$encoded&quotesCount=8&newsCount=0", "application/json")
        return parseYahooSearchJson(body)
    }

    private val ftTerRegex = Regex(
        """(?:Ongoing charge|Expense ratio|Total expense ratio)[^0-9]{0,200}([0-9]+(?:\.[0-9]+)?)\s*%""",
        RegexOption.IGNORE_CASE,
    )
    private val isinRegex = Regex("""^[A-Z]{2}[A-Z0-9]{9}[0-9]$""")

    fun parseFtOngoingChargeHtml(html: String): Double? {
        val m = ftTerRegex.find(html) ?: return null
        val pct = m.groupValues[1].toDoubleOrNull() ?: return null
        return if (pct.isFinite() && pct in 0.0..15.0) {
            round((pct / 100.0) * 100000.0) / 100000.0
        } else {
            null
        }
    }

    fun extractIsinFromFtSymbol(ftSymbol: String): String? {
        val prefix = ftSymbol.substringBefore(':').trim().uppercase(Locale.US)
        return if (isinRegex.matches(prefix)) prefix else null
    }

    private suspend fun fetchFtTerFromUrl(url: String): Double? = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", BROWSER_UA)
                .header("Accept", "text/html")
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@runCatching null
                parseFtOngoingChargeHtml(resp.body?.string().orEmpty())
            }
        }.getOrNull()
    }

    suspend fun lookupAssetTer(
        symbol: String,
        name: String = "",
        isinHint: String? = null,
        instrumentType: String? = null,
    ): AssetTerLookup = withContext(Dispatchers.IO) {
        val cleanIsin = isinHint?.trim()?.takeIf { it.isNotEmpty() }?.uppercase(Locale.US)
        val trimmedSym = symbol.trim()
        val def = cleanIsin?.let { FundCatalog.getByIsin(it) }
            ?: FundCatalog.ALL.firstOrNull {
                it.yahooSymbol.equals(trimmedSym, ignoreCase = true) ||
                    it.isin.equals(trimmedSym, ignoreCase = true)
            }
        if (def != null) {
            return@withContext AssetTerLookup(
                ocf = def.factsheet.ocf,
                isin = def.isin,
                ftSymbol = def.ftSymbol,
            )
        }
        if (instrumentType.equals("EQUITY", ignoreCase = true)) {
            return@withContext AssetTerLookup(ocf = 0.0, isin = cleanIsin, ftSymbol = null)
        }

        if (cleanIsin != null) {
            val ftSym = "$cleanIsin:EUR"
            val url = "https://markets.ft.com/data/funds/tearsheet/summary?s=${URLEncoder.encode(ftSym, "UTF-8")}"
            val direct = fetchFtTerFromUrl(url)
            if (direct != null) {
                return@withContext AssetTerLookup(ocf = direct, isin = cleanIsin, ftSymbol = ftSym)
            }
        }

        val baseSym = trimmedSym.substringBefore('.').trim()
        val shortWords = name.trim().split(Regex("\\s+")).take(5).joinToString(" ").trim()
        val queries = linkedSetOf<String>().apply {
            if (baseSym.length >= 2) add(baseSym)
            if (trimmedSym.length >= 2) add(trimmedSym)
            if (shortWords.length >= 3 && !shortWords.equals(trimmedSym, ignoreCase = true)) add(shortWords)
        }

        for (q in queries) {
            val searchUrl = "https://markets.ft.com/data/searchapi/searchsecurities?query=${URLEncoder.encode(q, "UTF-8")}"
            val candidates = runCatching {
                val req = Request.Builder()
                    .url(searchUrl)
                    .header("User-Agent", BROWSER_UA)
                    .header("Accept", "application/json")
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@runCatching emptyList()
                    val root = AppJson.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                    val arr = root["data"]?.jsonObject?.get("security") as? JsonArray ?: return@runCatching emptyList()
                    arr.mapNotNull { el ->
                        val obj = el.jsonObject
                        val relUrl = obj["url"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        if (!relUrl.contains("/funds/tearsheet/") && !relUrl.contains("/etfs/tearsheet/")) {
                            return@mapNotNull null
                        }
                        val ftSym = obj["symbol"]?.jsonPrimitive?.contentOrNull.orEmpty().trim()
                        val fullUrl = "https://markets.ft.com/data${relUrl.removePrefix("~")}"
                        Triple(fullUrl, ftSym, ftSym.endsWith(":EUR"))
                    }.sortedByDescending { it.third }.take(2)
                }
            }.getOrDefault(emptyList())

            for ((fullUrl, ftSym, _) in candidates) {
                val ocf = fetchFtTerFromUrl(fullUrl)
                if (ocf != null) {
                    return@withContext AssetTerLookup(
                        ocf = ocf,
                        isin = cleanIsin ?: extractIsinFromFtSymbol(ftSym),
                        ftSymbol = ftSym.ifEmpty { null },
                    )
                }
            }
        }

        AssetTerLookup(ocf = null, isin = cleanIsin, ftSymbol = null)
    }

    suspend fun resolveAssetQuote(symbol: String): AssetQuoteMeta {
        val encoded = URLEncoder.encode(symbol.trim(), "UTF-8")
        val body = getWithHosts("/v8/finance/chart/$encoded?range=5d&interval=1d", "application/json")
        val root = AppJson.parseToJsonElement(body).jsonObject
        val meta = root["chart"]?.jsonObject?.get("result")?.jsonArray?.firstOrNull()?.jsonObject
            ?.get("meta")?.jsonObject
            ?: throw IllegalArgumentException("Sin metadata para $symbol")

        val canonical = meta["symbol"]?.jsonPrimitive?.contentOrNull ?: symbol.trim()
        val currency = meta["currency"]?.jsonPrimitive?.contentOrNull ?: "EUR"
        val longName = meta["longName"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        val shortName = meta["shortName"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        val exchange = meta["exchangeName"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        val instType = meta["instrumentType"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty().ifEmpty { "ASSET" }

        val (series, _) = parseYahooChartWithCurrency(canonical, canonical, body)
        val latestNative = series.points.lastOrNull()?.nav
            ?: meta["regularMarketPrice"]?.jsonPrimitive?.doubleOrNull
            ?: 0.0

        val fxInfo = fxBaseCurrency(currency)
        val latestEur = if (fxInfo != null) {
            val (fxCcy, scale) = fxInfo
            runCatching {
                val fxPair = "${fxCcy}EUR=X"
                val fxBody = getWithHosts("/v8/finance/chart/${URLEncoder.encode(fxPair, "UTF-8")}?range=5d&interval=1d", "application/json")
                val (fxSeries, _) = parseYahooChartWithCurrency(fxPair, fxPair, fxBody)
                val rate = fxSeries.points.lastOrNull()?.nav ?: 1.0
                round(latestNative * scale * rate * 10000.0) / 10000.0
            }.getOrDefault(latestNative)
        } else {
            latestNative
        }

        val name = longName.ifEmpty { shortName.ifEmpty { canonical } }
        val displayShort = if (shortName.isNotEmpty() && shortName != canonical) shortName else name.take(24)
        val terInfo = lookupAssetTer(
            symbol = canonical,
            name = name,
            isinHint = null,
            instrumentType = instType,
        )

        return AssetQuoteMeta(
            symbol = canonical,
            name = name,
            shortName = displayShort,
            currency = currency,
            exchange = exchange,
            instrumentType = instType,
            latestPriceNative = latestNative,
            latestPriceEur = latestEur,
            ocf = terInfo.ocf,
            isin = terInfo.isin,
            ftSymbol = terInfo.ftSymbol,
        )
    }

    private val htmlTagRegex = Regex("""<[^>]+>""")
    private val multiSpaceRegex = Regex("""\s+""")
    private val pctCellRegex = Regex("""([0-9]+(?:\.[0-9]+)?)\s*%""")
    private val trRegex = Regex("""<tr[^>]*>(.*?)</tr>""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
    private val cellRegex = Regex("""<t[hd][^>]*>(.*?)</t[hd]>""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
    private val tableRegex = Regex("""<table[^>]*>(.*?)</table>""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
    private val holdingTickerRegex = Regex("""\s+(?:[A-Z0-9.]{1,8}\s+[A-Z0-9]|[A-Z0-9.]{1,8}):[A-Z]{2,5}$""")
    private val weightingsRegex = Regex("""weightings""", RegexOption.IGNORE_CASE)
    private val top10HeadingRegex = Regex("""top 10 holdings""", RegexOption.IGNORE_CASE)

    private fun stripHtmlTags(input: String): String {
        val noTags = input.replace(htmlTagRegex, " ")
        val decoded = noTags
            .replace("&amp;", "&")
            .replace("&nbsp;", " ")
            .replace("&#39;", "'")
            .replace("&quot;", "\"")
        return decoded.trim().replace(multiSpaceRegex, " ")
    }

    private fun parsePctCell(cell: String): Double? {
        val trimmed = cell.trim()
        // Skip signed 1-year performance cells like "+25.65%" or "-5.44%"
        if (trimmed.startsWith("+") || trimmed.startsWith("-")) return null
        val m = pctCellRegex.find(trimmed) ?: return null
        val v = m.groupValues[1].toDoubleOrNull() ?: return null
        return if (v.isFinite() && v in 0.0..100.0) round(v * 100.0) / 100.0 else null
    }

    private fun parseTableRows(tableHtml: String): List<List<String>> {
        val rows = mutableListOf<List<String>>()
        for (trMatch in trRegex.findAll(tableHtml)) {
            val inner = trMatch.groupValues[1]
            val cells = cellRegex.findAll(inner).map { stripHtmlTags(it.groupValues[1]) }.toList()
            if (cells.isNotEmpty()) rows.add(cells)
        }
        return rows
    }

    fun parseFtHoldingsHtml(html: String): ExternalHoldingsData? {
        val sectors = mutableListOf<NameWeight>()
        val rawMarkets = mutableListOf<NameWeight>()
        val topHoldings = mutableListOf<NameWeight>()
        var top10TotalPct: Double? = null

        val weightingsPos = weightingsRegex.find(html)?.range?.first ?: 0
        val top10Pos = top10HeadingRegex.find(html)?.range?.first ?: html.length

        if (weightingsPos < top10Pos) {
            val weightSlice = html.substring(weightingsPos, top10Pos)
            val tables = tableRegex.findAll(weightSlice).map { parseTableRows(it.groupValues[1]) }.toList()
            tables.getOrNull(0)?.forEach { row ->
                if (row.size >= 2 && row[0].isNotEmpty()) {
                    val pct = parsePctCell(row[1])
                    if (pct != null && pct > 0.0) sectors.add(NameWeight(row[0], pct))
                }
            }
            tables.getOrNull(1)?.forEach { row ->
                if (row.size >= 2 && row[0].isNotEmpty()) {
                    val pct = parsePctCell(row[1])
                    if (pct != null && pct > 0.0) rawMarkets.add(NameWeight(row[0], pct))
                }
            }
        }

        fun hasAny(names: Set<String>): Boolean =
            rawMarkets.any { m -> names.any { it.equals(m.name, ignoreCase = true) } && m.weightPct > 0.0 }

        val dropAmericas = hasAny(setOf("United States", "Canada", "Latin America"))
        val dropAsia = hasAny(setOf("Developed Asia", "Emerging Asia", "Japan", "Australasia"))
        val dropEurope = hasAny(setOf("Eurozone", "United Kingdom", "Europe - ex Euro", "Europe - Emerging"))

        val markets = rawMarkets.filter { m ->
            val n = m.name
            !(dropAmericas && n.equals("Americas", ignoreCase = true)) &&
                !(dropAsia && n.equals("Greater Asia", ignoreCase = true)) &&
                !(dropEurope && n.equals("Greater Europe", ignoreCase = true))
        }

        if (top10Pos < html.length) {
            val topSlice = html.substring(top10Pos)
            for (match in tableRegex.findAll(topSlice).take(3)) {
                val rows = parseTableRows(match.groupValues[1])
                if (top10TotalPct == null && rows.any { r -> r.any { it.contains("per cent of portfolio", ignoreCase = true) } }) {
                    for (r in rows) {
                        if (r.size >= 2 && r[0].contains("--")) {
                            top10TotalPct = parsePctCell(r[1])
                        }
                    }
                    continue
                }
                if (topHoldings.isEmpty()) {
                    for (r in rows) {
                        if (r.size >= 3) {
                            val pct = parsePctCell(r[2])
                            val cleanName = r[0].replace(holdingTickerRegex, "").trim()
                            if (cleanName.isNotEmpty() && pct != null && pct > 0.0) {
                                topHoldings.add(NameWeight(cleanName, pct))
                            }
                        } else if (r.size == 2) {
                            val pct = parsePctCell(r[1])
                            val cleanName = r[0].replace(holdingTickerRegex, "").trim()
                            if (cleanName.isNotEmpty() && !cleanName.contains("category", ignoreCase = true) && pct != null && pct > 0.0) {
                                topHoldings.add(NameWeight(cleanName, pct))
                            }
                        }
                    }
                }
            }
        }

        if (topHoldings.isEmpty() && sectors.isEmpty() && markets.isEmpty()) return null
        val trimmedTop = topHoldings.take(10)
        val total = top10TotalPct ?: trimmedTop.takeIf { it.isNotEmpty() }
            ?.let { round(it.sumOf { h -> h.weightPct } * 10.0) / 10.0 }
        return ExternalHoldingsData(
            top10TotalPct = total,
            topHoldings = trimmedTop,
            sectors = sectors,
            markets = markets,
            source = "ft",
        )
    }

    private suspend fun fetchFtHoldingsUrl(url: String): ExternalHoldingsData? = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", BROWSER_UA)
                .header("Accept", "text/html")
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@runCatching null
                parseFtHoldingsHtml(resp.body?.string().orEmpty())
            }
        }.getOrNull()
    }

    suspend fun fetchAssetHoldings(
        symbol: String,
        name: String = "",
        isinHint: String? = null,
        ftSymbolHint: String? = null,
    ): ExternalHoldingsData? = withContext(Dispatchers.IO) {
        val candidates = linkedSetOf<String>()
        val directSyms = listOfNotNull(
            ftSymbolHint?.trim()?.takeIf { it.isNotEmpty() },
            isinHint?.trim()?.takeIf { it.isNotEmpty() }?.let { "${it.uppercase(Locale.US)}:EUR" },
            isinHint?.trim()?.takeIf { it.isNotEmpty() }?.let { "${it.uppercase(Locale.US)}:USD" },
        )
        for (s in directSyms) {
            val enc = URLEncoder.encode(s, "UTF-8")
            candidates.add("https://markets.ft.com/data/funds/tearsheet/holdings?s=$enc")
            candidates.add("https://markets.ft.com/data/etfs/tearsheet/holdings?s=$enc")
        }
        for (url in candidates) {
            val hit = fetchFtHoldingsUrl(url)
            if (hit != null) return@withContext hit
        }

        val trimmedSym = symbol.trim()
        val baseSym = trimmedSym.substringBefore('.').trim()
        val shortWords = name.trim().split(Regex("\\s+")).take(5).joinToString(" ").trim()
        val queries = linkedSetOf<String>().apply {
            if (isinHint != null && isinHint.isNotBlank()) add(isinHint.trim())
            if (baseSym.length >= 2) add(baseSym)
            if (trimmedSym.length >= 2) add(trimmedSym)
            if (shortWords.length >= 3 && !shortWords.equals(trimmedSym, ignoreCase = true)) add(shortWords)
        }

        for (q in queries) {
            val searchUrl = "https://markets.ft.com/data/searchapi/searchsecurities?query=${URLEncoder.encode(q, "UTF-8")}"
            val searchUrls = runCatching {
                val req = Request.Builder()
                    .url(searchUrl)
                    .header("User-Agent", BROWSER_UA)
                    .header("Accept", "application/json")
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@runCatching emptyList<String>()
                    val root = AppJson.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                    val arr = root["data"]?.jsonObject?.get("security") as? JsonArray ?: return@runCatching emptyList()
                    arr.mapNotNull { el ->
                        val obj = el.jsonObject
                        val rel = obj["url"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        if (!rel.contains("/funds/tearsheet/") && !rel.contains("/etfs/tearsheet/")) {
                            return@mapNotNull null
                        }
                        val ftSym = obj["symbol"]?.jsonPrimitive?.contentOrNull.orEmpty().trim()
                        val rank = when {
                            ftSym.endsWith(":EUR") -> 0
                            ftSym.endsWith(":USD") -> 1
                            else -> 2
                        }
                        val holdingsPath = rel.removePrefix("~").replace("/summary", "/holdings")
                        rank to "https://markets.ft.com/data$holdingsPath"
                    }.sortedBy { it.first }.map { it.second }.distinct().take(4)
                }
            }.getOrDefault(emptyList())

            for (url in searchUrls) {
                val hit = fetchFtHoldingsUrl(url)
                if (hit != null) return@withContext hit
            }
        }
        null
    }

    suspend fun fetchAssetsInEur(
        specs: List<AssetFetchSpec>,
        cached: NavCacheFile?,
    ): NavFetchOutcome = coroutineScope {
        val warnings = mutableListOf<String>()
        val pending = mutableListOf<Triple<AssetFetchSpec, FundNavSeries, String>>()
        val outSeries = LinkedHashMap<String, FundNavSeries>()
        val neededFx = sortedSetOf<String>()
        var anyLive = false

        val jobs = specs.map { spec ->
            async {
                val enc = URLEncoder.encode(spec.symbol, "UTF-8")
                val res = runCatching {
                    val body = getWithHosts("/v8/finance/chart/$enc?range=10y&interval=1d", "application/json")
                    parseYahooChartWithCurrency(spec.id, spec.symbol, body)
                }
                spec to res
            }
        }

        // Fetch MSCI World EUR benchmark (EUNL.DE fallback IWDA.AS) in parallel for Beta calculation
        val benchJob = async {
            val benchSymbols = listOf("EUNL.DE", "IWDA.AS")
            for (sym in benchSymbols) {
                val enc = URLEncoder.encode(sym, "UTF-8")
                val hit = runCatching {
                    val body = getWithHosts("/v8/finance/chart/$enc?range=10y&interval=1d", "application/json")
                    parseYahooChartWithCurrency(BENCHMARK_SERIES_KEY, sym, body).first
                }.getOrNull()
                if (hit != null && hit.points.size >= 60) {
                    return@async hit
                }
            }
            null
        }

        for ((spec, res) in jobs.awaitAll()) {
            res.onSuccess { (series, ccy) ->
                anyLive = true
                fxBaseCurrency(ccy)?.let { neededFx.add(it.first) }
                pending.add(Triple(spec, series, ccy))
            }.onFailure { err ->
                val prev = cached?.series?.get(spec.id)
                val ftSym = spec.ftSymbol
                if (ftSym != null) {
                    val ftRes = runCatching { fetchFtLatest(ftSym) }
                    if (ftRes.isSuccess) {
                        val pt = ftRes.getOrThrow()
                        anyLive = true
                        warnings.add("${spec.id}: fallback FT (${pt.date})")
                        outSeries[spec.id] = if (prev != null) {
                            val merged = prev.points.associateBy { it.date }.toSortedMap()
                            if (!merged.containsKey(pt.date)) merged[pt.date] = pt
                            prev.copy(source = "yahoo+ft", isStale = false, points = merged.values.toList())
                        } else {
                            FundNavSeries(spec.id, "ft", ftSym, "EUR", false, listOf(pt))
                        }
                        return@onFailure
                    }
                }
                if (prev != null) {
                    outSeries[spec.id] = prev.copy(isStale = true)
                    warnings.add("${spec.id}: usando caché local (${err.message}).")
                } else {
                    warnings.add("Sin datos para ${spec.id}: ${err.message}")
                }
            }
        }

        val benchLive = benchJob.await()
        if (benchLive != null) {
            outSeries[BENCHMARK_SERIES_KEY] = benchLive
        } else {
            cached?.series?.get(BENCHMARK_SERIES_KEY)?.let {
                outSeries[BENCHMARK_SERIES_KEY] = it.copy(isStale = true)
            }
        }

        val fxMap = mutableMapOf<String, FundNavSeries>()
        val fxJobs = neededFx.map { ccy ->
            async {
                val pair = "${ccy}EUR=X"
                val enc = URLEncoder.encode(pair, "UTF-8")
                ccy to runCatching {
                    val body = getWithHosts("/v8/finance/chart/$enc?range=10y&interval=1d", "application/json")
                    parseYahooChartWithCurrency(pair, pair, body).first
                }.getOrNull()
            }
        }
        for ((ccy, s) in fxJobs.awaitAll()) {
            if (s != null) fxMap[ccy] = s
        }

        for ((spec, series, ccy) in pending) {
            val fx = fxBaseCurrency(ccy)?.first?.let { fxMap[it] }
            outSeries[spec.id] = if (fx != null) {
                convertSeriesToEur(series, ccy, fx)
            } else {
                series
            }
        }

        if (outSeries.isEmpty()) {
            throw IllegalStateException(warnings.joinToString(" | ").ifEmpty { "Sin datos de mercado." })
        }

        NavFetchOutcome(
            series = outSeries,
            fetchedAt = Instant.now().toString(),
            origin = if (anyLive) "live" else "cache",
            warnings = warnings,
        )
    }
}
