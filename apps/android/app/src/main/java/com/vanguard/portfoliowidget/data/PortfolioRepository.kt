package com.vanguard.portfoliowidget.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.vanguard.portfoliowidget.domain.ALL_PORTFOLIOS_ID
import com.vanguard.portfoliowidget.domain.AppJson
import com.vanguard.portfoliowidget.domain.BENCHMARK_SERIES_KEY
import com.vanguard.portfoliowidget.domain.ExternalHoldingsData
import com.vanguard.portfoliowidget.domain.FundNavSeries
import com.vanguard.portfoliowidget.domain.HoldingsCacheFile
import com.vanguard.portfoliowidget.domain.NavCacheFile
import com.vanguard.portfoliowidget.domain.PortfolioConfigV2
import com.vanguard.portfoliowidget.domain.PrettyJson
import com.vanguard.portfoliowidget.domain.collectUniqueFetchSpecs
import com.vanguard.portfoliowidget.domain.createDefaultConfigV2
import com.vanguard.portfoliowidget.domain.parseOrMigrateConfigJson
import com.vanguard.portfoliowidget.widget.WidgetUpdater
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Duration
import java.time.Instant

private val Context.widgetPrefsDataStore by preferencesDataStore(name = "widget_prefs")

data class WidgetBinding(
    val portfolioId: String,
    val range: String,
    val mode: String, // "percent" | "eur"
)

class PortfolioRepository(private val context: Context) {

    private val configFile = File(context.filesDir, "portfolio.json")
    private val backupFile = File(context.filesDir, "portfolio.backup.json")
    private val v1BackupFile = File(context.filesDir, "portfolio.v1.backup.json")
    private val navCacheFile = File(context.filesDir, "nav_cache.json")
    private val holdingsCacheFile = File(context.filesDir, "holdings_cache.json")

    private val cacheTtlSeconds = 4L * 60L * 60L
    private val holdingsCacheTtlSeconds = 7L * 24L * 60L * 60L

    private fun portfolioKey(widgetId: Int) = stringPreferencesKey("widget_${widgetId}_portfolio_id")
    private fun rangeKey(widgetId: Int) = stringPreferencesKey("widget_${widgetId}_range")
    private fun modeKey(widgetId: Int) = stringPreferencesKey("widget_${widgetId}_mode")

    val driveEmailKey = stringPreferencesKey("drive_email")
    val driveFileIdKey = stringPreferencesKey("drive_file_id")
    val driveLastSyncKey = stringPreferencesKey("drive_last_sync")

    fun loadConfigSync(): PortfolioConfigV2 {
        if (configFile.exists()) {
            runCatching {
                val raw = configFile.readText()
                val res = parseOrMigrateConfigJson(raw)
                if (res.migratedFromV1) {
                    v1BackupFile.writeText(raw)
                    configFile.writeText(PrettyJson.encodeToString(PortfolioConfigV2.serializer(), res.config))
                }
                return res.config
            }
        }
        return createDefaultConfigV2()
    }

    suspend fun loadConfig(): PortfolioConfigV2 = withContext(Dispatchers.IO) {
        loadConfigSync()
    }

    suspend fun saveConfig(config: PortfolioConfigV2, notifyWidgets: Boolean = true): PortfolioConfigV2 =
        withContext(Dispatchers.IO) {
            val stamped = config.copy(
                schemaVersion = 2,
                updatedAt = Instant.now().toString(),
            )
            configFile.writeText(PrettyJson.encodeToString(PortfolioConfigV2.serializer(), stamped))
            if (notifyWidgets) {
                refreshAllWidgets()
            }
            stamped
        }

    suspend fun backupConfig(config: PortfolioConfigV2) = withContext(Dispatchers.IO) {
        backupFile.writeText(PrettyJson.encodeToString(PortfolioConfigV2.serializer(), config))
    }

    suspend fun exportConfigJson(): String = withContext(Dispatchers.IO) {
        PrettyJson.encodeToString(PortfolioConfigV2.serializer(), loadConfig())
    }

    suspend fun importConfigJson(rawJson: String): PortfolioConfigV2 = withContext(Dispatchers.IO) {
        val current = loadConfig()
        backupConfig(current)
        val res = parseOrMigrateConfigJson(rawJson)
        saveConfig(res.config, notifyWidgets = true)
    }

    suspend fun loadNavCache(): NavCacheFile? = withContext(Dispatchers.IO) {
        if (navCacheFile.exists()) {
            runCatching {
                return@withContext AppJson.decodeFromString(NavCacheFile.serializer(), navCacheFile.readText())
            }
        }
        null
    }

    suspend fun loadSnapshotFallback(): NavCacheFile? = withContext(Dispatchers.IO) {
        runCatching {
            val raw = context.assets.open("liveSnapshot.json").bufferedReader().use { it.readText() }
            AppJson.decodeFromString(NavCacheFile.serializer(), raw)
        }.getOrNull()
    }

    fun loadBestLocalSeriesSync(): Map<String, FundNavSeries> {
        if (navCacheFile.exists()) {
            runCatching {
                val cached = AppJson.decodeFromString(NavCacheFile.serializer(), navCacheFile.readText())
                if (cached.series.isNotEmpty()) return cached.series
            }
        }
        return runCatching {
            val raw = context.assets.open("liveSnapshot.json").bufferedReader().use { it.readText() }
            AppJson.decodeFromString(NavCacheFile.serializer(), raw).series
        }.getOrDefault(emptyMap())
    }

    private fun isCacheFresh(cache: NavCacheFile): Boolean {
        val ts = runCatching { Instant.parse(cache.fetchedAt) }.getOrNull() ?: return false
        val age = Duration.between(ts, Instant.now()).seconds
        return age in 0..cacheTtlSeconds
    }

    suspend fun fetchNavHistory(
        forceRefresh: Boolean = false,
        overrideConfig: PortfolioConfigV2? = null,
    ): NavFetchOutcome {
        val cfg = overrideConfig ?: loadConfig()
        val specs = cfg.collectUniqueFetchSpecs()
        val cached = loadNavCache()

        if (!forceRefresh && cached != null && isCacheFresh(cached)) {
            val allPresent = specs.all { cached.series.containsKey(it.id) } &&
                cached.series.containsKey(BENCHMARK_SERIES_KEY)
            if (allPresent) {
                return NavFetchOutcome(
                    series = cached.series,
                    fetchedAt = cached.fetchedAt,
                    origin = "cache",
                    warnings = emptyList(),
                )
            }
        }

        return try {
            val live = YahooFinanceClient.fetchAssetsInEur(specs, cached)
            val merged = cached?.series.orEmpty().toMutableMap()
            merged.putAll(live.series)
            withContext(Dispatchers.IO) {
                navCacheFile.writeText(
                    AppJson.encodeToString(
                        NavCacheFile.serializer(),
                        NavCacheFile(fetchedAt = live.fetchedAt, series = merged),
                    ),
                )
            }
            live.copy(series = merged)
        } catch (e: Exception) {
            if (cached != null && cached.series.isNotEmpty()) {
                NavFetchOutcome(
                    series = cached.series.mapValues { (_, v) -> v.copy(isStale = true) },
                    fetchedAt = cached.fetchedAt,
                    origin = "cache",
                    warnings = listOf(e.message ?: "Sin conexión"),
                )
            } else {
                val snap = loadSnapshotFallback()
                if (snap != null) {
                    NavFetchOutcome(
                        series = snap.series,
                        fetchedAt = snap.fetchedAt,
                        origin = "snapshot",
                        warnings = listOf("Mostrando snapshot inicial embebido."),
                    )
                } else {
                    throw e
                }
            }
        }
    }

    private fun isHoldingsFresh(data: ExternalHoldingsData): Boolean {
        val ts = runCatching { Instant.parse(data.fetchedAt) }.getOrNull() ?: return false
        val age = Duration.between(ts, Instant.now()).seconds
        return age in 0..holdingsCacheTtlSeconds
    }

    suspend fun loadHoldingsCache(): HoldingsCacheFile = withContext(Dispatchers.IO) {
        if (holdingsCacheFile.exists()) {
            runCatching {
                return@withContext AppJson.decodeFromString(
                    HoldingsCacheFile.serializer(),
                    holdingsCacheFile.readText(),
                )
            }
        }
        HoldingsCacheFile()
    }

    suspend fun fetchAssetHoldings(
        symbol: String,
        name: String = "",
        isin: String? = null,
        ftSymbol: String? = null,
        forceRefresh: Boolean = false,
    ): ExternalHoldingsData {
        val cacheKey = isin?.trim()?.takeIf { it.isNotEmpty() }?.uppercase()
            ?: symbol.trim().uppercase()
        val cache = loadHoldingsCache()
        val cached = cache.items[cacheKey]
        if (!forceRefresh && cached != null && isHoldingsFresh(cached)) {
            return cached
        }
        val fetched = runCatching {
            YahooFinanceClient.fetchAssetHoldings(symbol, name, isin, ftSymbol)
        }.getOrNull()

        if (fetched != null && (fetched.topHoldings.isNotEmpty() || fetched.sectors.isNotEmpty() || fetched.markets.isNotEmpty())) {
            val stamped = fetched.copy(key = cacheKey, fetchedAt = Instant.now().toString())
            val nextItems = cache.items.toMutableMap().apply { put(cacheKey, stamped) }
            withContext(Dispatchers.IO) {
                runCatching {
                    holdingsCacheFile.writeText(
                        AppJson.encodeToString(HoldingsCacheFile.serializer(), HoldingsCacheFile(nextItems)),
                    )
                }
            }
            return stamped
        }
        return cached ?: ExternalHoldingsData(key = cacheKey, source = "ft", fetchedAt = Instant.now().toString())
    }

    suspend fun getWidgetBinding(widgetId: Int): WidgetBinding {
        val cfg = loadConfig()
        val prefs = context.widgetPrefsDataStore.data.first()
        val rawPf = prefs[portfolioKey(widgetId)] ?: cfg.activePortfolioId
        val validPf = if (rawPf == ALL_PORTFOLIOS_ID || cfg.portfolios.any { it.id == rawPf }) {
            rawPf
        } else {
            cfg.portfolios.first().id
        }
        return WidgetBinding(
            portfolioId = validPf,
            range = prefs[rangeKey(widgetId)] ?: cfg.display.defaultRange,
            mode = prefs[modeKey(widgetId)] ?: cfg.display.defaultMode,
        )
    }

    suspend fun saveWidgetBinding(widgetId: Int, binding: WidgetBinding) {
        context.widgetPrefsDataStore.edit { prefs ->
            prefs[portfolioKey(widgetId)] = binding.portfolioId
            prefs[rangeKey(widgetId)] = binding.range
            prefs[modeKey(widgetId)] = binding.mode
        }
    }

    suspend fun getDriveMetadata(): Triple<String?, String?, String?> {
        val prefs = context.widgetPrefsDataStore.data.first()
        return Triple(prefs[driveEmailKey], prefs[driveFileIdKey], prefs[driveLastSyncKey])
    }

    suspend fun saveDriveMetadata(email: String?, fileId: String?, lastSyncedAt: String?) {
        context.widgetPrefsDataStore.edit { prefs ->
            if (email != null) prefs[driveEmailKey] = email else prefs.remove(driveEmailKey)
            if (fileId != null) prefs[driveFileIdKey] = fileId else prefs.remove(driveFileIdKey)
            if (lastSyncedAt != null) prefs[driveLastSyncKey] = lastSyncedAt else prefs.remove(driveLastSyncKey)
        }
    }

    suspend fun refreshAllWidgets() {
        runCatching { WidgetUpdater.refreshAll(context, this) }
    }
}
