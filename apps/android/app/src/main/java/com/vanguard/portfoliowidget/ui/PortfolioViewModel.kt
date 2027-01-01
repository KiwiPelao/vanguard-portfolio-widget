package com.vanguard.portfoliowidget.ui

import android.app.Application
import android.app.PendingIntent
import android.content.Intent
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.vanguard.portfoliowidget.BuildConfig
import com.vanguard.portfoliowidget.data.AndroidUpdateInfo
import com.vanguard.portfoliowidget.data.DriveAuthResult
import com.vanguard.portfoliowidget.data.GitHubApkUpdater
import com.vanguard.portfoliowidget.data.GoogleDriveSyncManager
import com.vanguard.portfoliowidget.data.PortfolioRepository
import com.vanguard.portfoliowidget.data.YahooFinanceClient
import com.vanguard.portfoliowidget.domain.ALL_PORTFOLIOS_ID
import com.vanguard.portfoliowidget.domain.AssetQuoteMeta
import com.vanguard.portfoliowidget.domain.AssetTerLookup
import com.vanguard.portfoliowidget.domain.CustomFactsheetOverride
import com.vanguard.portfoliowidget.domain.ExternalHoldingsData
import com.vanguard.portfoliowidget.domain.FundNavSeries
import com.vanguard.portfoliowidget.domain.PortfolioAnalytics
import com.vanguard.portfoliowidget.domain.PortfolioConfigV2
import com.vanguard.portfoliowidget.domain.PortfolioSummaryAnalytics
import com.vanguard.portfoliowidget.domain.YahooSearchHit
import com.vanguard.portfoliowidget.domain.createDefaultConfigV2
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class DriveUiState(
    val connected: Boolean = false,
    val email: String? = null,
    val lastSyncedAt: String? = null,
    val busy: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

data class UpdateUiState(
    val status: String = "idle", // idle | checking | available | up-to-date | error
    val info: AndroidUpdateInfo? = null,
    val error: String? = null,
)

data class AppUiState(
    val config: PortfolioConfigV2 = createDefaultConfigV2(),
    val seriesMap: Map<String, FundNavSeries> = emptyMap(),
    val analytics: PortfolioSummaryAnalytics? = null,
    val activeRange: String = "YTD",
    val displayMode: String = "percent",
    val selectedAssetId: String? = null,
    val dataOrigin: String = "snapshot",
    val refreshing: Boolean = false,
    val error: String? = null,
    val toast: String? = null,
    val drive: DriveUiState = DriveUiState(),
    val update: UpdateUiState = UpdateUiState(),
    val pendingDriveResolution: PendingIntent? = null,
    val pendingDriveDirection: String = "auto",
)

class PortfolioViewModel(application: Application) : AndroidViewModel(application) {
    private val repo = PortfolioRepository(application)
    private val driveManager = GoogleDriveSyncManager(application, repo)
    private val apkUpdater = GitHubApkUpdater(application)

    private val _state = MutableStateFlow(AppUiState())
    val state: StateFlow<AppUiState> = _state.asStateFlow()

    val appVersion: String = BuildConfig.VERSION_NAME
    private var configLoaded = false
    private var pendingPortfolioId: String? = null

    init {
        viewModelScope.launch {
            val rawCfg = repo.loadConfig()
            val reqId = pendingPortfolioId
            pendingPortfolioId = null
            val cfg = if (
                reqId != null &&
                (reqId == ALL_PORTFOLIOS_ID || rawCfg.portfolios.any { it.id == reqId }) &&
                reqId != rawCfg.activePortfolioId
            ) {
                repo.saveConfig(rawCfg.copy(activePortfolioId = reqId))
            } else {
                rawCfg
            }
            configLoaded = true
            val (email, fileId, lastSync) = repo.getDriveMetadata()
            _state.update {
                it.copy(
                    config = cfg,
                    activeRange = cfg.display.defaultRange,
                    displayMode = cfg.display.defaultMode,
                    drive = DriveUiState(
                        connected = fileId != null || email != null,
                        email = email,
                        lastSyncedAt = lastSync,
                    ),
                )
            }
            refreshMarketData(forceRefresh = false, overrideConfig = cfg)
            checkForUpdates(silent = true)
            backfillMissingTers(cfg)
        }
    }

    private fun backfillMissingTers(cfg: PortfolioConfigV2) {
        val missing = LinkedHashMap<String, Triple<String, String, Pair<String?, String?>>>()
        for (p in cfg.portfolios) {
            for (f in p.funds) {
                if (f.ocf == null) {
                    val inst = if (f.category.equals("EQUITY", ignoreCase = true)) "EQUITY" else null
                    missing[f.symbol.uppercase()] = Triple(f.symbol, f.name.ifBlank { f.shortName }, f.isin to inst)
                }
            }
        }
        if (missing.isEmpty()) return
        viewModelScope.launch {
            val found = mutableMapOf<String, AssetTerLookup>()
            for ((key, item) in missing) {
                val (sym, name, extra) = item
                val res = runCatching {
                    YahooFinanceClient.lookupAssetTer(sym, name, extra.first, extra.second)
                }.getOrNull()
                if (res?.ocf != null && res.ocf.isFinite()) {
                    found[key] = res
                }
            }
            if (found.isEmpty()) return@launch
            var changed = false
            val current = _state.value.config
            val patched = current.copy(
                portfolios = current.portfolios.map { p ->
                    p.copy(
                        funds = p.funds.map { f ->
                            if (f.ocf != null) return@map f
                            val hit = found[f.symbol.uppercase()] ?: return@map f
                            changed = true
                            f.copy(
                                ocf = hit.ocf,
                                isin = f.isin ?: hit.isin,
                                ftSymbol = f.ftSymbol ?: hit.ftSymbol,
                            )
                        },
                    )
                },
            )
            if (changed) {
                val saved = repo.saveConfig(patched, notifyWidgets = true)
                _state.update { it.copy(config = saved) }
                recomputeAnalytics()
            }
        }
    }

    fun selectPortfolio(portfolioId: String) {
        if (!configLoaded) {
            pendingPortfolioId = portfolioId
            return
        }
        val cur = _state.value.config
        if (portfolioId != ALL_PORTFOLIOS_ID && cur.portfolios.none { it.id == portfolioId }) return
        viewModelScope.launch {
            val next = repo.saveConfig(cur.copy(activePortfolioId = portfolioId))
            _state.update { it.copy(config = next, selectedAssetId = null) }
            recomputeAnalytics()
        }
    }

    fun setRange(range: String) {
        _state.update { it.copy(activeRange = range) }
        recomputeAnalytics()
    }

    fun toggleDisplayMode() {
        val current = _state.value
        if (current.displayMode == "percent" && current.analytics?.hasRealPositions != true) {
            showToast("Introduce tu capital en Ajustes → Posiciones para ver €.")
            return
        }
        val next = if (current.displayMode == "eur") "percent" else "eur"
        _state.update { it.copy(displayMode = next) }
    }

    fun selectFund(id: String) {
        _state.update {
            it.copy(selectedAssetId = if (it.selectedAssetId == id) null else id)
        }
    }

    fun clearFundSelection() {
        _state.update { it.copy(selectedAssetId = null) }
    }

    fun refreshMarketData(forceRefresh: Boolean = true, overrideConfig: PortfolioConfigV2? = null) {
        viewModelScope.launch {
            _state.update { it.copy(refreshing = true, error = null) }
            try {
                val cfg = overrideConfig ?: _state.value.config
                val outcome = repo.fetchNavHistory(forceRefresh = forceRefresh, overrideConfig = cfg)
                _state.update {
                    it.copy(
                        seriesMap = outcome.series,
                        dataOrigin = outcome.origin,
                        refreshing = false,
                    )
                }
                recomputeAnalytics()
                if (forceRefresh) repo.refreshAllWidgets()
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        refreshing = false,
                        error = e.message ?: "No se pudieron cargar los datos.",
                    )
                }
            }
        }
    }

    private fun recomputeAnalytics() {
        val st = _state.value
        if (st.seriesMap.isEmpty()) return
        val analytics = runCatching {
            PortfolioAnalytics.compute(st.seriesMap, st.config, st.activeRange)
        }.getOrNull()
        _state.update { it.copy(analytics = analytics) }
    }

    fun saveConfig(next: PortfolioConfigV2) {
        viewModelScope.launch {
            val sortedConfig = next.copy(
                portfolios = next.portfolios.map { p ->
                    p.copy(funds = PortfolioAnalytics.sortHoldingsByWeight(p.funds))
                },
            )
            val saved = repo.saveConfig(sortedConfig)
            val eff = PortfolioAnalytics.resolveEffectivePortfolio(saved)
            val hasShares = eff.entry.funds.any { it.shares > 0.0 }
            val nextMode = if (saved.display.defaultMode == "eur" && hasShares) "eur" else "percent"
            _state.update {
                it.copy(
                    config = saved,
                    activeRange = saved.display.defaultRange,
                    displayMode = nextMode,
                    selectedAssetId = null,
                )
            }
            val missingAny = saved.portfolios.any { p ->
                p.funds.any { f -> !_state.value.seriesMap.containsKey(f.id) && !_state.value.seriesMap.containsKey(f.symbol) }
            }
            if (missingAny) {
                refreshMarketData(forceRefresh = true, overrideConfig = saved)
            } else {
                recomputeAnalytics()
            }
            showToast("Ajustes guardados y widgets actualizados.")
        }
    }

    suspend fun searchAssets(query: String): List<YahooSearchHit> =
        YahooFinanceClient.searchAssets(query)

    suspend fun resolveAssetQuote(symbol: String): AssetQuoteMeta =
        YahooFinanceClient.resolveAssetQuote(symbol)

    suspend fun lookupAssetTer(
        symbol: String,
        name: String,
        isin: String?,
        instrumentType: String?,
    ): AssetTerLookup = YahooFinanceClient.lookupAssetTer(symbol, name, isin, instrumentType)

    suspend fun exportConfigJson(): String = repo.exportConfigJson()

    fun importConfigJson(rawJson: String) {
        viewModelScope.launch {
            try {
                val imported = repo.importConfigJson(rawJson)
                _state.update { it.copy(config = imported, selectedAssetId = null) }
                refreshMarketData(forceRefresh = true, overrideConfig = imported)
                showToast("Importadas ${imported.portfolios.size} cartera(s).")
            } catch (e: Exception) {
                showToast("JSON inválido: ${e.message}")
            }
        }
    }

    fun startDriveSync(direction: String = "auto") {
        viewModelScope.launch {
            _state.update { it.copy(drive = it.drive.copy(busy = true, error = null, message = null), pendingDriveDirection = direction) }
            try {
                when (val auth = driveManager.requestAuthorization()) {
                    is DriveAuthResult.Authorized -> executeDriveSyncWithToken(auth.accessToken, direction)
                    is DriveAuthResult.NeedsResolution -> {
                        _state.update { it.copy(pendingDriveResolution = auth.pendingIntent) }
                    }
                }
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        drive = it.drive.copy(
                            busy = false,
                            error = e.message ?: "No se pudo conectar con Google Drive.",
                        ),
                    )
                }
            }
        }
    }

    fun onDriveResolutionResult(data: Intent?) {
        _state.update { it.copy(pendingDriveResolution = null) }
        val token = runCatching { driveManager.extractTokenFromIntent(data) }.getOrNull()
        if (token.isNullOrBlank()) {
            _state.update {
                it.copy(drive = it.drive.copy(busy = false, error = "Autorización cancelada o no disponible."))
            }
            return
        }
        viewModelScope.launch {
            executeDriveSyncWithToken(token, _state.value.pendingDriveDirection)
        }
    }

    fun consumeDriveResolution() {
        _state.update { it.copy(pendingDriveResolution = null) }
    }

    private suspend fun executeDriveSyncWithToken(token: String, direction: String) {
        try {
            val out = driveManager.sync(token, direction)
            _state.update {
                it.copy(
                    config = out.config,
                    drive = DriveUiState(
                        connected = true,
                        email = out.email,
                        lastSyncedAt = out.lastSyncedAt,
                        busy = false,
                        message = "Sincronizado en tu Drive privado (appDataFolder).",
                    ),
                )
            }
            refreshMarketData(forceRefresh = false, overrideConfig = out.config)
        } catch (e: Exception) {
            _state.update {
                it.copy(
                    drive = it.drive.copy(
                        busy = false,
                        error = e.message ?: "Error sincronizando con Google Drive.",
                    ),
                )
            }
        }
    }

    fun disconnectDrive() {
        viewModelScope.launch {
            driveManager.disconnect()
            _state.update { it.copy(drive = DriveUiState(message = "Google Drive desconectado.")) }
        }
    }

    fun checkForUpdates(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) {
                _state.update { it.copy(update = it.update.copy(status = "checking", error = null)) }
            }
            try {
                val info = apkUpdater.checkForUpdate()
                _state.update {
                    it.copy(
                        update = UpdateUiState(
                            status = if (info.available) "available" else if (silent) it.update.status else "up-to-date",
                            info = info,
                        ),
                    )
                }
            } catch (e: Exception) {
                if (!silent) {
                    _state.update {
                        it.copy(update = UpdateUiState(status = "error", error = e.message ?: "Error comprobando actualizaciones."))
                    }
                }
            }
        }
    }

    fun openUpdateInBrowser() {
        val url = _state.value.update.info?.apkDownloadUrl ?: return
        runCatching { apkUpdater.openDownloadInBrowser(url) }
            .onFailure { e ->
                _state.update {
                    it.copy(update = it.update.copy(status = "error", error = e.message ?: "No se pudo abrir la descarga."))
                }
            }
    }

    fun latestNavMap(): Map<String, Double> {
        val out = mutableMapOf<String, Double>()
        for ((k, s) in _state.value.seriesMap) {
            val last = s.points.lastOrNull()?.nav ?: continue
            out[k] = last
            s.symbol?.let { out[it] = last }
        }
        return out
    }

    suspend fun fetchAssetHoldings(
        symbol: String,
        name: String = "",
        isin: String? = null,
        ftSymbol: String? = null,
        forceRefresh: Boolean = false,
    ): ExternalHoldingsData =
        repo.fetchAssetHoldings(symbol, name, isin, ftSymbol, forceRefresh)

    fun saveCustomFactsheet(holdingId: String, override: CustomFactsheetOverride?) {
        viewModelScope.launch {
            val current = _state.value.config
            val eff = PortfolioAnalytics.resolveEffectivePortfolio(current, seriesMap = _state.value.seriesMap)
            val matchSym = eff.entry.funds.firstOrNull { it.id == holdingId }?.symbol?.uppercase()
            val patched = current.copy(
                portfolios = current.portfolios.map { p ->
                    p.copy(
                        funds = p.funds.map { f ->
                            if (f.id == holdingId || (matchSym != null && f.symbol.uppercase() == matchSym)) {
                                f.copy(customFactsheet = override)
                            } else {
                                f
                            }
                        },
                    )
                },
            )
            val saved = repo.saveConfig(patched, notifyWidgets = true)
            _state.update { it.copy(config = saved) }
            recomputeAnalytics()
            showToast(if (override != null) "Ficha manual guardada" else "Restablecida ficha automática")
        }
    }

    fun showToast(msg: String) {
        _state.update { it.copy(toast = msg) }
    }

    fun clearToast() {
        _state.update { it.copy(toast = null) }
    }
}
