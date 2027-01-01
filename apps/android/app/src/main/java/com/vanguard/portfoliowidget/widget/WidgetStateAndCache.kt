package com.vanguard.portfoliowidget.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.state.updateAppWidgetState
import com.vanguard.portfoliowidget.data.PortfolioRepository
import com.vanguard.portfoliowidget.data.WidgetBinding
import com.vanguard.portfoliowidget.domain.FundNavSeries
import com.vanguard.portfoliowidget.domain.PortfolioAnalytics
import com.vanguard.portfoliowidget.domain.PortfolioConfigV2
import com.vanguard.portfoliowidget.domain.PortfolioSummaryAnalytics
import java.util.concurrent.ConcurrentHashMap

val WIDGET_PORTFOLIO_ID_KEY = stringPreferencesKey("portfolio_id")
val WIDGET_RANGE_KEY = stringPreferencesKey("range")
val WIDGET_MODE_KEY = stringPreferencesKey("mode")
val WIDGET_DATA_REV_KEY = longPreferencesKey("data_rev")
val WIDGET_ACTION_SEQ_KEY = longPreferencesKey("action_seq")

enum class WidgetLayoutTier {
    MINI_NARROW,
    MINI_WIDE,
    COMPACT_SQUARE,
    NARROW_LIST,
    COMPACT_WIDE,
    FULL_LIST,
}

fun resolveWidgetLayoutTier(widthDp: Float, heightDp: Float): WidgetLayoutTier = when {
    heightDp < 100f && widthDp < 220f -> WidgetLayoutTier.MINI_NARROW
    heightDp < 100f -> WidgetLayoutTier.MINI_WIDE
    heightDp < 215f && widthDp < 215f -> WidgetLayoutTier.COMPACT_SQUARE
    heightDp >= 215f && widthDp < 215f -> WidgetLayoutTier.NARROW_LIST
    heightDp < 215f -> WidgetLayoutTier.COMPACT_WIDE
    else -> WidgetLayoutTier.FULL_LIST
}

fun shouldShowSparklines(widthDp: Float): Boolean = widthDp >= 255f

fun resolveWidgetRanges(widthDp: Float): List<String> = when {
    widthDp < 215f -> listOf("1S", "1M", "3M")
    widthDp < 290f -> listOf("1S", "1M", "3M", "1A")
    else -> listOf("1S", "1M", "3M", "1A", "3A")
}

data class WidgetRenderSnapshot(
    val key: String,
    val effId: String,
    val title: String,
    val backgroundOpacity: Float,
    val analytics: PortfolioSummaryAnalytics?,
    val heroBitmap: Bitmap?,
    val sparklines: Map<String, Bitmap>,
)

object WidgetRenderCache {
    @Volatile
    private var cachedDataRev: Long = Long.MIN_VALUE

    @Volatile
    private var cachedConfig: PortfolioConfigV2? = null

    @Volatile
    private var cachedSeries: Map<String, FundNavSeries>? = null

    private val snapshots = ConcurrentHashMap<Int, WidgetRenderSnapshot>()

    fun buildSnapshotKey(
        appWidgetId: Int,
        dataRev: Long,
        portfolioId: String,
        range: String,
    ): String = "$appWidgetId|$dataRev|$portfolioId|$range"

    fun getOrCompute(
        context: Context,
        appWidgetId: Int,
        dataRev: Long,
        portfolioId: String,
        range: String,
        fallbackConfig: PortfolioConfigV2,
        fallbackSeries: Map<String, FundNavSeries>,
    ): WidgetRenderSnapshot {
        val key = buildSnapshotKey(appWidgetId, dataRev, portfolioId, range)
        snapshots[appWidgetId]?.let { existing ->
            if (existing.key == key && cachedDataRev == dataRev) return existing
        }

        synchronized(this) {
            snapshots[appWidgetId]?.let { existing ->
                if (existing.key == key && cachedDataRev == dataRev) return existing
            }

            if (cachedConfig == null || cachedSeries == null || cachedDataRev != dataRev) {
                val repo = PortfolioRepository(context)
                cachedConfig = runCatching { repo.loadConfigSync() }.getOrElse { fallbackConfig }
                cachedSeries = repo.loadBestLocalSeriesSync().ifEmpty { fallbackSeries }
                cachedDataRev = dataRev
            }

            val cfg = cachedConfig ?: fallbackConfig
            val series = cachedSeries ?: fallbackSeries
            val eff = PortfolioAnalytics.resolveEffectivePortfolio(cfg, portfolioId, series)
            val analytics = if (series.isNotEmpty()) {
                runCatching {
                    PortfolioAnalytics.computeForEntry(series, eff.entry, range, eff.portfolioBreakdown)
                }.getOrNull()
            } else {
                null
            }
            val heroBitmap = analytics?.let {
                ChartBitmapRenderer.renderHeroChart(
                    points = it.chartPoints,
                    isPositive = PortfolioAnalytics.isPositive(it.periodReturnPct),
                )
            }
            val sparklines = analytics?.funds?.take(20)?.associate { f ->
                f.id to ChartBitmapRenderer.renderSparkline(
                    points = f.sparkline,
                    isPositive = f.periodReturnPct >= -0.0005,
                )
            }.orEmpty()

            val snap = WidgetRenderSnapshot(
                key = key,
                effId = eff.id,
                title = eff.name,
                backgroundOpacity = cfg.display.backgroundOpacity.coerceIn(0.65, 1.0).toFloat(),
                analytics = analytics,
                heroBitmap = heroBitmap,
                sparklines = sparklines,
            )
            snapshots[appWidgetId] = snap
            return snap
        }
    }

    fun evict(appWidgetId: Int) {
        snapshots.remove(appWidgetId)
    }

    fun invalidateData() {
        synchronized(this) {
            cachedDataRev = Long.MIN_VALUE
            cachedConfig = null
            cachedSeries = null
            snapshots.clear()
        }
    }
}

object WidgetUpdater {
    private val RECEIVER_CLASSES = listOf(
        PortfolioWidgetReceiver::class.java,
        PortfolioWideWidgetReceiver::class.java,
        PortfolioSmallWidgetReceiver::class.java,
        PortfolioMiniWidgetReceiver::class.java,
    )

    suspend fun getAllGlanceTargets(context: Context): List<Pair<Int, GlanceId>> {
        val awm = AppWidgetManager.getInstance(context)
        val glanceMgr = GlanceAppWidgetManager(context)
        val seen = LinkedHashMap<Int, GlanceId>()
        for (cls in RECEIVER_CLASSES) {
            val ids = awm.getAppWidgetIds(ComponentName(context, cls))
            for (id in ids) {
                if (id == AppWidgetManager.INVALID_APPWIDGET_ID || seen.containsKey(id)) continue
                val gId = runCatching { glanceMgr.getGlanceIdBy(id) }.getOrNull() ?: continue
                seen[id] = gId
            }
        }
        return seen.entries.map { it.key to it.value }
    }

    suspend fun pushWidgetBinding(
        context: Context,
        appWidgetId: Int,
        glanceId: GlanceId,
        binding: WidgetBinding,
        bumpDataRev: Boolean,
    ) {
        val now = System.currentTimeMillis()
        if (bumpDataRev) {
            WidgetRenderCache.invalidateData()
        } else {
            WidgetRenderCache.evict(appWidgetId)
        }
        updateAppWidgetState(context, glanceId) { prefs ->
            prefs[WIDGET_PORTFOLIO_ID_KEY] = binding.portfolioId
            prefs[WIDGET_RANGE_KEY] = binding.range
            prefs[WIDGET_MODE_KEY] = binding.mode
            if (bumpDataRev) {
                prefs[WIDGET_DATA_REV_KEY] = now
            }
            prefs[WIDGET_ACTION_SEQ_KEY] = (prefs[WIDGET_ACTION_SEQ_KEY] ?: 0L) + 1L
        }
        PortfolioGlanceWidget().update(context, glanceId)
    }

    suspend fun refreshAll(context: Context, repo: PortfolioRepository) {
        WidgetRenderCache.invalidateData()
        val now = System.currentTimeMillis()
        for ((appWidgetId, glanceId) in getAllGlanceTargets(context)) {
            val fallback = repo.getWidgetBinding(appWidgetId)
            updateAppWidgetState(context, glanceId) { prefs ->
                prefs[WIDGET_PORTFOLIO_ID_KEY] = prefs[WIDGET_PORTFOLIO_ID_KEY] ?: fallback.portfolioId
                prefs[WIDGET_RANGE_KEY] = prefs[WIDGET_RANGE_KEY] ?: fallback.range
                prefs[WIDGET_MODE_KEY] = prefs[WIDGET_MODE_KEY] ?: fallback.mode
                prefs[WIDGET_DATA_REV_KEY] = now
                prefs[WIDGET_ACTION_SEQ_KEY] = (prefs[WIDGET_ACTION_SEQ_KEY] ?: 0L) + 1L
            }
            PortfolioGlanceWidget().update(context, glanceId)
        }
    }
}
