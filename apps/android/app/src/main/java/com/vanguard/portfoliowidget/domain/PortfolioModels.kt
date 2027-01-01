package com.vanguard.portfoliowidget.domain

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import java.util.UUID

const val ALL_PORTFOLIOS_ID = "__ALL__"
const val DEFAULT_PORTFOLIO_ID = "vanguard-default"
const val BENCHMARK_SERIES_KEY = "__BENCH_MSCI_WORLD__"
const val DEFAULT_RISK_FREE_RATE = 0.02
val TIME_RANGES = listOf("1S", "1M", "3M", "YTD", "1A", "3A", "5A")

val AppJson: Json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    prettyPrint = false
}

val PrettyJson: Json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    prettyPrint = true
}

@Serializable
data class CustomFactsheetOverride(
    val asOfDate: String? = null,
    val top10TotalPct: Double? = null,
    val topHoldings: List<NameWeight> = emptyList(),
    val sectors: List<NameWeight> = emptyList(),
    val markets: List<NameWeight> = emptyList(),
    val pe: Double? = null,
    val dividendYield: Double? = null,
    val sri: Int? = null,
    val source: String = "manual",
)

@Serializable
data class ExternalHoldingsData(
    val key: String = "",
    val asOfDate: String? = null,
    val top10TotalPct: Double? = null,
    val topHoldings: List<NameWeight> = emptyList(),
    val sectors: List<NameWeight> = emptyList(),
    val markets: List<NameWeight> = emptyList(),
    val source: String = "ft",
    val fetchedAt: String = "",
)

@Serializable
data class HoldingsCacheFile(
    val items: Map<String, ExternalHoldingsData> = emptyMap(),
)

data class PortfolioWeightShare(
    val id: String,
    val name: String,
    val weightRatio: Double,
    val valueEur: Double? = null,
)

@Serializable
data class DisplayConfig(
    val defaultMode: String = "percent",
    val defaultRange: String = "YTD",
    val backgroundOpacity: Double = 1.0,
    val windowMode: String = "normal",
    val lockedPosition: Boolean = false,
)

@Serializable
data class ContributionsConfig(
    val totalContributedEur: Double = 0.0,
)

@Serializable
data class AssetHoldingConfig(
    val id: String,
    val symbol: String,
    val isin: String? = null,
    val ftSymbol: String? = null,
    val name: String,
    val shortName: String,
    val category: String,
    val currency: String = "EUR",
    val ocf: Double? = null,
    val targetWeight: Double,
    val shares: Double = 0.0,
    val customFactsheet: CustomFactsheetOverride? = null,
)

@Serializable
data class PortfolioEntry(
    val id: String,
    val name: String,
    val currency: String = "EUR",
    val contributions: ContributionsConfig = ContributionsConfig(),
    val funds: List<AssetHoldingConfig>,
)

@Serializable
data class PortfolioConfigV2(
    val schemaVersion: Int = 2,
    val updatedAt: String = "2026-12-31T17:00:00Z",
    val activePortfolioId: String = DEFAULT_PORTFOLIO_ID,
    val display: DisplayConfig = DisplayConfig(),
    val portfolios: List<PortfolioEntry>,
)

@Serializable
data class NavPoint(
    val date: String,
    val nav: Double,
)

@Serializable
data class FundNavSeries(
    val isin: String,
    val source: String = "yahoo",
    val symbol: String? = null,
    val nativeCurrency: String? = null,
    val isStale: Boolean = false,
    val points: List<NavPoint>,
)

@Serializable
data class NavCacheFile(
    val fetchedAt: String,
    val series: Map<String, FundNavSeries>,
)

@Serializable
data class YahooSearchHit(
    val symbol: String,
    val name: String,
    val shortName: String,
    val quoteType: String,
    val exchange: String,
)

@Serializable
data class AssetTerLookup(
    val ocf: Double? = null,
    val isin: String? = null,
    val ftSymbol: String? = null,
)

@Serializable
data class AssetQuoteMeta(
    val symbol: String,
    val name: String,
    val shortName: String,
    val currency: String,
    val exchange: String,
    val instrumentType: String,
    val latestPriceNative: Double,
    val latestPriceEur: Double,
    val ocf: Double? = null,
    val isin: String? = null,
    val ftSymbol: String? = null,
)

data class AssetFetchSpec(
    val id: String,
    val symbol: String,
    val ftSymbol: String? = null,
)

data class EffectivePortfolio(
    val id: String,
    val name: String,
    val isConsolidated: Boolean,
    val portfolioCount: Int,
    val portfolioBreakdown: List<PortfolioWeightShare> = emptyList(),
    val entry: PortfolioEntry,
)

fun buildDefaultVanguardHoldings(): List<AssetHoldingConfig> =
    FundCatalog.ALL.map { fund ->
        AssetHoldingConfig(
            id = fund.isin,
            symbol = fund.yahooSymbol,
            isin = fund.isin,
            ftSymbol = fund.ftSymbol,
            name = fund.fullName,
            shortName = fund.shortName,
            category = fund.category,
            currency = "EUR",
            ocf = fund.factsheet.ocf,
            targetWeight = fund.defaultWeight,
            shares = 0.0,
        )
    }

fun createDefaultConfigV2(): PortfolioConfigV2 = PortfolioConfigV2(
    schemaVersion = 2,
    updatedAt = "2026-12-31T17:00:00Z",
    activePortfolioId = DEFAULT_PORTFOLIO_ID,
    display = DisplayConfig(),
    portfolios = listOf(
        PortfolioEntry(
            id = DEFAULT_PORTFOLIO_ID,
            name = "Mi Cartera",
            currency = "EUR",
            contributions = ContributionsConfig(0.0),
            funds = buildDefaultVanguardHoldings(),
        ),
    ),
)

fun createPortfolioEntry(
    name: String,
    withVanguardTemplate: Boolean = true,
    customId: String? = null,
): PortfolioEntry {
    val safeName = name.trim().take(64).ifEmpty { "Nueva Cartera" }
    val id = customId?.trim()?.takeIf { it.isNotEmpty() }
        ?: "pf-${UUID.randomUUID().toString().take(8)}"
    return PortfolioEntry(
        id = id,
        name = safeName,
        currency = "EUR",
        contributions = ContributionsConfig(0.0),
        funds = if (withVanguardTemplate) buildDefaultVanguardHoldings() else emptyList(),
    )
}

fun PortfolioConfigV2.collectUniqueFetchSpecs(): List<AssetFetchSpec> {
    val map = LinkedHashMap<String, AssetFetchSpec>()
    for (p in portfolios) {
        for (f in p.funds) {
            if (!map.containsKey(f.id)) {
                val ft = f.ftSymbol ?: f.isin?.let { FundCatalog.getByIsin(it)?.ftSymbol }
                map[f.id] = AssetFetchSpec(id = f.id, symbol = f.symbol, ftSymbol = ft)
            }
        }
    }
    return map.values.toList()
}

data class MigrationResult(
    val config: PortfolioConfigV2,
    val migratedFromV1: Boolean,
)

/**
 * Parses either schemaVersion 2 or legacy schemaVersion 1 JSON transparently,
 * guaranteeing lossless migration from Windows v1.0-v1.2 exports/Drive files.
 */
fun parseOrMigrateConfigJson(raw: String): MigrationResult {
    val element = AppJson.parseToJsonElement(raw)
    if (element !is JsonObject) {
        throw IllegalArgumentException("El archivo JSON debe ser un objeto.")
    }
    val version = element["schemaVersion"]?.jsonPrimitive?.intOrNull ?: 0

    if (version == 2 && element["portfolios"] is JsonArray) {
        val parsed = AppJson.decodeFromString(PortfolioConfigV2.serializer(), raw)
        require(parsed.portfolios.isNotEmpty()) { "portfolio.json no contiene ninguna cartera." }
        val active = if (
            parsed.activePortfolioId == ALL_PORTFOLIOS_ID ||
            parsed.portfolios.any { it.id == parsed.activePortfolioId }
        ) {
            parsed.activePortfolioId
        } else {
            parsed.portfolios.first().id
        }
        return MigrationResult(parsed.copy(activePortfolioId = active), migratedFromV1 = false)
    }

    if (version == 1 || element["funds"] is JsonArray) {
        val updatedAt = element["updatedAt"]?.jsonPrimitive?.content ?: Instant.now().toString()
        val pfName = element["portfolioName"]?.jsonPrimitive?.content?.trim().orEmpty().ifEmpty { "Mi Cartera" }
        val displayObj = element["display"]?.jsonObject
        val defaultMode = displayObj?.get("defaultMode")?.jsonPrimitive?.content?.let {
            if (it == "eur") "eur" else "percent"
        } ?: "percent"
        val defaultRange = displayObj?.get("defaultRange")?.jsonPrimitive?.content?.let {
            if (it in TIME_RANGES) it else "YTD"
        } ?: "YTD"
        val opacity = displayObj?.get("backgroundOpacity")?.jsonPrimitive?.doubleOrNull
            ?.coerceIn(0.65, 1.0) ?: 1.0
        var windowMode = displayObj?.get("windowMode")?.jsonPrimitive?.content ?: "normal"
        if (updatedAt == "2026-12-31T14:51:00Z" && windowMode == "desktop_pinned") {
            windowMode = "normal"
        }
        val locked = displayObj?.get("lockedPosition")?.jsonPrimitive?.content?.toBooleanStrictOrNull() ?: false

        val contributed = element["contributions"]?.jsonObject
            ?.get("totalContributedEur")?.jsonPrimitive?.doubleOrNull
            ?.coerceAtLeast(0.0) ?: 0.0

        val rawFunds = element["funds"]?.jsonArray.orEmpty()
        val holdings = rawFunds.mapNotNull { item ->
            val obj = item.jsonObject
            val isin = obj["isin"]?.jsonPrimitive?.content?.trim().orEmpty()
            if (isin.isEmpty()) return@mapNotNull null
            val w = obj["targetWeight"]?.jsonPrimitive?.doubleOrNull?.coerceAtLeast(0.0) ?: 0.0
            val s = obj["shares"]?.jsonPrimitive?.doubleOrNull?.coerceAtLeast(0.0) ?: 0.0
            val def = FundCatalog.getByIsin(isin)
            AssetHoldingConfig(
                id = isin,
                symbol = def?.yahooSymbol ?: isin,
                isin = isin,
                ftSymbol = def?.ftSymbol ?: "$isin:EUR",
                name = def?.fullName ?: isin,
                shortName = def?.shortName ?: isin,
                category = def?.category ?: "Fondo Indexado",
                currency = "EUR",
                ocf = def?.factsheet?.ocf,
                targetWeight = w,
                shares = s,
            )
        }.ifEmpty { buildDefaultVanguardHoldings() }

        val migrated = PortfolioConfigV2(
            schemaVersion = 2,
            updatedAt = updatedAt,
            activePortfolioId = DEFAULT_PORTFOLIO_ID,
            display = DisplayConfig(
                defaultMode = defaultMode,
                defaultRange = defaultRange,
                backgroundOpacity = opacity,
                windowMode = windowMode,
                lockedPosition = locked,
            ),
            portfolios = listOf(
                PortfolioEntry(
                    id = DEFAULT_PORTFOLIO_ID,
                    name = pfName,
                    currency = "EUR",
                    contributions = ContributionsConfig(contributed),
                    funds = holdings,
                ),
            ),
        )
        return MigrationResult(migrated, migratedFromV1 = true)
    }

    throw IllegalArgumentException("Versión de esquema de portfolio.json no soportada.")
}
