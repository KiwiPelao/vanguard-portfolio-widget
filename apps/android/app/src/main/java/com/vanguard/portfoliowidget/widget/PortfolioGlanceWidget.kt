package com.vanguard.portfoliowidget.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.state.GlanceStateDefinition
import androidx.glance.state.PreferencesGlanceStateDefinition
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import com.vanguard.portfoliowidget.data.PortfolioRepository
import com.vanguard.portfoliowidget.domain.Formatters
import com.vanguard.portfoliowidget.domain.FundAnalytics
import com.vanguard.portfoliowidget.domain.PortfolioSummaryAnalytics
import com.vanguard.portfoliowidget.ui.MainActivity

private val OledBlack = Color(0xFF000000)
private val AppleGreen = Color(0xFF30D158)
private val AppleGreenSolid = Color(0xFF1F9D42)
private val AppleRed = Color(0xFFFF453A)
private val AppleRedSolid = Color(0xFFD93025)
private val TextPrimary = Color(0xFFFFFFFF)
private val TextSecondary = Color(0xFF98989D)
private val SurfacePill = Color(0x26FFFFFF)
private val DividerColor = Color(0x18FFFFFF)

class PortfolioGlanceWidget : GlanceAppWidget() {

    companion object {
        const val EXTRA_PORTFOLIO_ID = "extra_portfolio_id"
    }

    override val sizeMode: SizeMode = SizeMode.Exact

    override val stateDefinition: GlanceStateDefinition<*> = PreferencesGlanceStateDefinition

    override suspend fun onDelete(context: Context, glanceId: GlanceId) {
        val appWidgetId = runCatching {
            GlanceAppWidgetManager(context).getAppWidgetId(glanceId)
        }.getOrNull()
        if (appWidgetId != null && appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            WidgetRenderCache.evict(appWidgetId)
        }
        super.onDelete(context, glanceId)
    }

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = PortfolioRepository(context)
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(id)
        val initialBinding = repo.getWidgetBinding(appWidgetId)
        val initialCfg = repo.loadConfig()
        val initialSeries = runCatching {
            repo.fetchNavHistory(forceRefresh = false, overrideConfig = initialCfg).series
        }.getOrElse {
            repo.loadBestLocalSeriesSync()
        }

        provideContent {
            val prefs = currentState<Preferences>()
            // Reading action_seq subscribes this composition to every ActionCallback mutation.
            @Suppress("UNUSED_EXPRESSION")
            prefs[WIDGET_ACTION_SEQ_KEY]
            val portfolioId = prefs[WIDGET_PORTFOLIO_ID_KEY] ?: initialBinding.portfolioId
            val range = prefs[WIDGET_RANGE_KEY] ?: initialBinding.range
            val mode = prefs[WIDGET_MODE_KEY] ?: initialBinding.mode
            val dataRev = prefs[WIDGET_DATA_REV_KEY] ?: 0L

            val snapshot = WidgetRenderCache.getOrCompute(
                context = context,
                appWidgetId = appWidgetId,
                dataRev = dataRev,
                portfolioId = portfolioId,
                range = range,
                fallbackConfig = initialCfg,
                fallbackSeries = initialSeries,
            )
            val cardBg = OledBlack.copy(alpha = snapshot.backgroundOpacity)
            val openAppIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(EXTRA_PORTFOLIO_ID, snapshot.effId)
            }
            val size = LocalSize.current
            val tier = resolveWidgetLayoutTier(size.width.value, size.height.value)
            val widgetRanges = resolveWidgetRanges(size.width.value)
            val analytics = snapshot.analytics
            val heroBitmap = snapshot.heroBitmap

            if (analytics == null || heroBitmap == null) {
                EmptyWidgetCard(title = snapshot.title, bg = cardBg, openIntent = openAppIntent)
            } else {
                when (tier) {
                    WidgetLayoutTier.MINI_NARROW -> MiniNarrowWidgetContent(
                        title = snapshot.title,
                        analytics = analytics,
                        mode = mode,
                        bg = cardBg,
                        openIntent = openAppIntent,
                    )

                    WidgetLayoutTier.MINI_WIDE -> MiniWideWidgetContent(
                        title = snapshot.title,
                        analytics = analytics,
                        mode = mode,
                        heroBitmap = heroBitmap,
                        bg = cardBg,
                        openIntent = openAppIntent,
                    )

                    WidgetLayoutTier.COMPACT_SQUARE -> CompactSquareWidgetContent(
                        title = snapshot.title,
                        analytics = analytics,
                        mode = mode,
                        range = range,
                        ranges = widgetRanges,
                        heroBitmap = heroBitmap,
                        bg = cardBg,
                        openIntent = openAppIntent,
                    )

                    WidgetLayoutTier.NARROW_LIST -> NarrowListWidgetContent(
                        title = snapshot.title,
                        analytics = analytics,
                        mode = mode,
                        range = range,
                        ranges = widgetRanges,
                        heroBitmap = heroBitmap,
                        bg = cardBg,
                        openIntent = openAppIntent,
                    )

                    WidgetLayoutTier.COMPACT_WIDE -> CompactWideWidgetContent(
                        title = snapshot.title,
                        analytics = analytics,
                        mode = mode,
                        range = range,
                        ranges = widgetRanges,
                        heroBitmap = heroBitmap,
                        bg = cardBg,
                        openIntent = openAppIntent,
                    )

                    WidgetLayoutTier.FULL_LIST -> FullWidgetContent(
                        title = snapshot.title,
                        analytics = analytics,
                        mode = mode,
                        range = range,
                        ranges = widgetRanges,
                        heroBitmap = heroBitmap,
                        sparklines = snapshot.sparklines,
                        showSparklines = shouldShowSparklines(size.width.value),
                        compactHeaderChart = size.height.value < 260f,
                        bg = cardBg,
                        openIntent = openAppIntent,
                    )
                }
            }
        }
    }

    private fun formatTerLabel(analytics: PortfolioSummaryAnalytics): String? =
        analytics.weightedOcf?.let {
            "TER ${if (analytics.weightedOcfPartial) "~" else ""}${Formatters.formatWeightES(it, 2)}"
        }

    private fun resolvePrimaryDisplay(
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        eurDecimals: Int,
    ): Triple<Boolean, String, Color> {
        val showEur = mode == "eur" && analytics.hasRealPositions && analytics.totalValueEur != null
        val isPos = analytics.periodReturnPct >= -0.0005
        val primaryText = if (showEur && analytics.totalValueEur != null) {
            Formatters.formatEurES(analytics.totalValueEur, decimals = eurDecimals)
        } else {
            Formatters.formatPercentES(analytics.periodReturnPct)
        }
        val primaryColor = if (showEur) TextPrimary else if (isPos) AppleGreen else AppleRed
        return Triple(showEur, primaryText, primaryColor)
    }

    @Composable
    private fun EmptyWidgetCard(title: String, bg: Color, openIntent: Intent) {
        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(20.dp)
                .padding(12.dp)
                .clickable(actionStartActivity(openIntent)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = title,
                style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 13.sp, fontWeight = FontWeight.Bold),
                maxLines = 1,
            )
            Spacer(GlanceModifier.height(3.dp))
            Text(
                text = "Toca para cargar cotizaciones…",
                style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 11.sp),
                maxLines = 2,
            )
        }
    }

    // 2×1 ultra-compact strip (2 direct children)
    @Composable
    private fun MiniNarrowWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        bg: Color,
        openIntent: Intent,
    ) {
        val (showEur, primaryText, primaryColor) = resolvePrimaryDisplay(analytics, mode, eurDecimals = 0)
        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(18.dp)
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openIntent)),
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 11.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                ActionPill(
                    label = if (showEur) "€" else "%",
                    compact = true,
                    onClick = actionRunCallback<TogglePrivacyAction>(),
                )
            }
            Row(
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .padding(top = 1.dp)
                    .clickable(actionStartActivity(openIntent)),
                verticalAlignment = Alignment.Bottom,
            ) {
                Text(
                    text = primaryText,
                    modifier = GlanceModifier.defaultWeight(),
                    style = TextStyle(color = ColorProvider(primaryColor), fontSize = 17.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                Text(
                    text = Formatters.formatPercentES(analytics.dailyReturnPct),
                    style = TextStyle(
                        color = ColorProvider(if (analytics.dailyReturnPct >= 0.0) AppleGreen else AppleRed),
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Medium,
                    ),
                    maxLines = 1,
                )
            }
        }
    }

    // 3×1 / 4×1 horizontal slim bar (3 direct children)
    @Composable
    private fun MiniWideWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        heroBitmap: android.graphics.Bitmap,
        bg: Color,
        openIntent: Intent,
    ) {
        val (showEur, primaryText, primaryColor) = resolvePrimaryDisplay(analytics, mode, eurDecimals = 0)
        val terLabel = formatTerLabel(analytics)
        Row(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(18.dp)
                .padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openIntent)),
            ) {
                Text(
                    text = if (terLabel != null) "$title · $terLabel" else title,
                    style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 9.5.sp, fontWeight = FontWeight.Medium),
                    maxLines = 1,
                )
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(
                        text = primaryText,
                        style = TextStyle(color = ColorProvider(primaryColor), fontSize = 19.sp, fontWeight = FontWeight.Bold),
                        maxLines = 1,
                    )
                    Spacer(GlanceModifier.width(5.dp))
                    Text(
                        text = "1D ${Formatters.formatPercentES(analytics.dailyReturnPct)}",
                        style = TextStyle(
                            color = ColorProvider(if (analytics.dailyReturnPct >= 0.0) AppleGreen else AppleRed),
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Medium,
                        ),
                        maxLines = 1,
                    )
                }
            }
            Box(
                modifier = GlanceModifier
                    .width(84.dp)
                    .height(34.dp)
                    .padding(horizontal = 4.dp)
                    .clickable(actionStartActivity(openIntent)),
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    provider = ImageProvider(heroBitmap),
                    contentDescription = "Gráfico $title",
                    modifier = GlanceModifier.fillMaxSize(),
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                ActionPill(
                    label = if (showEur) "€" else "%",
                    compact = true,
                    onClick = actionRunCallback<TogglePrivacyAction>(),
                )
                Spacer(GlanceModifier.height(3.dp))
                ActionPill(
                    label = "↻",
                    compact = true,
                    onClick = actionRunCallback<RefreshWidgetAction>(),
                )
            }
        }
    }

    // 2×2 narrow & short card (4 direct children)
    @Composable
    private fun CompactSquareWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        range: String,
        ranges: List<String>,
        heroBitmap: android.graphics.Bitmap,
        bg: Color,
        openIntent: Intent,
    ) {
        val (showEur, primaryText, primaryColor) = resolvePrimaryDisplay(analytics, mode, eurDecimals = 0)
        val terLabel = formatTerLabel(analytics)
        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(20.dp)
                .padding(horizontal = 10.dp, vertical = 8.dp),
        ) {
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openIntent)),
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 11.5.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                ActionPill(
                    label = if (showEur) "€" else "%",
                    compact = true,
                    onClick = actionRunCallback<TogglePrivacyAction>(),
                )
                Spacer(GlanceModifier.width(3.dp))
                ActionPill(
                    label = "↻",
                    compact = true,
                    onClick = actionRunCallback<RefreshWidgetAction>(),
                )
            }

            Column(
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .padding(top = 2.dp)
                    .clickable(actionStartActivity(openIntent)),
            ) {
                Text(
                    text = primaryText,
                    style = TextStyle(color = ColorProvider(primaryColor), fontSize = 20.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                Text(
                    text = "1D ${Formatters.formatPercentES(analytics.dailyReturnPct)}${terLabel?.let { " · $it" }.orEmpty()}",
                    style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 9.sp),
                    maxLines = 1,
                )
            }

            Image(
                provider = ImageProvider(heroBitmap),
                contentDescription = "Gráfico $title",
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .defaultWeight()
                    .padding(vertical = 2.dp)
                    .clickable(actionStartActivity(openIntent)),
            )

            RangeBar(ranges = ranges, active = range, compact = true)
        }
    }

    // 2×3 / 2×4 narrow vertical list (5 direct children + LazyColumn)
    @Composable
    private fun NarrowListWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        range: String,
        ranges: List<String>,
        heroBitmap: android.graphics.Bitmap,
        bg: Color,
        openIntent: Intent,
    ) {
        val (showEur, primaryText, primaryColor) = resolvePrimaryDisplay(analytics, mode, eurDecimals = 0)
        val terLabel = formatTerLabel(analytics)
        val firstId = analytics.funds.firstOrNull()?.id

        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(20.dp)
                .padding(horizontal = 10.dp, vertical = 8.dp),
        ) {
            // 1. Header
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openIntent)),
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 11.5.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                ActionPill(
                    label = if (showEur) "€" else "%",
                    compact = true,
                    onClick = actionRunCallback<TogglePrivacyAction>(),
                )
                Spacer(GlanceModifier.width(3.dp))
                ActionPill(
                    label = "↻",
                    compact = true,
                    onClick = actionRunCallback<RefreshWidgetAction>(),
                )
            }

            // 2. KPI + 1D / TER
            Column(
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .padding(top = 2.dp)
                    .clickable(actionStartActivity(openIntent)),
            ) {
                Text(
                    text = primaryText,
                    style = TextStyle(color = ColorProvider(primaryColor), fontSize = 20.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                Text(
                    text = "1D ${Formatters.formatPercentES(analytics.dailyReturnPct)}${terLabel?.let { " · $it" }.orEmpty()}",
                    style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 9.sp),
                    maxLines = 1,
                )
            }

            // 3. Compact chart
            Image(
                provider = ImageProvider(heroBitmap),
                contentDescription = "Evolución $title",
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .height(36.dp)
                    .padding(top = 2.dp)
                    .clickable(actionStartActivity(openIntent)),
            )

            // 4. Range bar
            Box(modifier = GlanceModifier.fillMaxWidth().padding(top = 2.dp, bottom = 3.dp)) {
                RangeBar(ranges = ranges, active = range, compact = true)
            }

            // 5. Scrollable fund list without sparklines so narrow cards stay readable
            LazyColumn(
                modifier = GlanceModifier.fillMaxWidth().defaultWeight(),
            ) {
                items(
                    items = analytics.funds,
                    itemId = { (it.id.hashCode().toLong() and 0x7FFFFFFFL) + 1L },
                ) { f ->
                    Column(modifier = GlanceModifier.fillMaxWidth()) {
                        if (f.id != firstId) {
                            Box(modifier = GlanceModifier.fillMaxWidth().height(1.dp).background(DividerColor)) {}
                        }
                        NarrowFundRow(fund = f, showEur = showEur, openIntent = openIntent)
                    }
                }
            }
        }
    }

    // 3×2 / 4×2 wide compact card (3 direct children)
    @Composable
    private fun CompactWideWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        range: String,
        ranges: List<String>,
        heroBitmap: android.graphics.Bitmap,
        bg: Color,
        openIntent: Intent,
    ) {
        val (showEur, primaryText, primaryColor) = resolvePrimaryDisplay(analytics, mode, eurDecimals = 0)
        val terLabel = formatTerLabel(analytics)

        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(22.dp)
                .padding(horizontal = 14.dp, vertical = 9.dp),
        ) {
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    modifier = GlanceModifier.clickable(actionStartActivity(openIntent)),
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 13.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                if (terLabel != null) {
                    Text(
                        text = " · $terLabel",
                        modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openIntent)),
                        style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 9.5.sp, fontWeight = FontWeight.Medium),
                        maxLines = 1,
                    )
                } else {
                    Spacer(GlanceModifier.defaultWeight())
                }
                ActionPill(
                    label = if (showEur) "€" else "%",
                    onClick = actionRunCallback<TogglePrivacyAction>(),
                )
                Spacer(GlanceModifier.width(4.dp))
                ActionPill(
                    label = "↻",
                    onClick = actionRunCallback<RefreshWidgetAction>(),
                )
            }

            Row(
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .defaultWeight()
                    .padding(vertical = 3.dp)
                    .clickable(actionStartActivity(openIntent)),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = GlanceModifier.defaultWeight()) {
                    Text(
                        text = primaryText,
                        style = TextStyle(color = ColorProvider(primaryColor), fontSize = 23.sp, fontWeight = FontWeight.Bold),
                        maxLines = 1,
                    )
                    Text(
                        text = "1D ${Formatters.formatPercentES(analytics.dailyReturnPct)} · ${Formatters.formatShortDateES(analytics.lastNavDate)}",
                        style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 9.5.sp),
                        maxLines = 1,
                    )
                }
                Box(
                    modifier = GlanceModifier.width(116.dp).height(46.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Image(
                        provider = ImageProvider(heroBitmap),
                        contentDescription = "Gráfico $title",
                        modifier = GlanceModifier.fillMaxSize(),
                    )
                }
            }

            RangeBar(ranges = ranges, active = range)
        }
    }

    // 3×3 / 4×3 / 4×4 full list card (5 direct children + LazyColumn)
    @Composable
    private fun FullWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        range: String,
        ranges: List<String>,
        heroBitmap: android.graphics.Bitmap,
        sparklines: Map<String, android.graphics.Bitmap>,
        showSparklines: Boolean,
        compactHeaderChart: Boolean,
        bg: Color,
        openIntent: Intent,
    ) {
        val (showEur, primaryText, primaryColor) = resolvePrimaryDisplay(analytics, mode, eurDecimals = 2)
        val terLabel = formatTerLabel(analytics)
        val firstId = analytics.funds.firstOrNull()?.id

        // Exactly 5 direct children in root Column to stay strictly under Glance's 10-child cap.
        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(22.dp)
                .padding(horizontal = 13.dp, vertical = 10.dp),
        ) {
            // 1. Header with portfolio title, TER label, privacy toggle, and refresh
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    modifier = GlanceModifier.clickable(actionStartActivity(openIntent)),
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 13.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                if (terLabel != null) {
                    Text(
                        text = " · $terLabel",
                        modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openIntent)),
                        style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 9.5.sp, fontWeight = FontWeight.Medium),
                        maxLines = 1,
                    )
                } else {
                    Spacer(GlanceModifier.defaultWeight())
                }
                ActionPill(
                    label = if (showEur) "€" else "%",
                    onClick = actionRunCallback<TogglePrivacyAction>(),
                )
                Spacer(GlanceModifier.width(4.dp))
                ActionPill(
                    label = "↻",
                    onClick = actionRunCallback<RefreshWidgetAction>(),
                )
            }

            // 2. Hero KPI + 1D return
            Row(
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .padding(top = 2.dp)
                    .clickable(actionStartActivity(openIntent)),
                verticalAlignment = Alignment.Bottom,
            ) {
                Text(
                    text = primaryText,
                    modifier = GlanceModifier.defaultWeight(),
                    style = TextStyle(color = ColorProvider(primaryColor), fontSize = 24.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                Text(
                    text = "1D ${Formatters.formatPercentES(analytics.dailyReturnPct)}",
                    style = TextStyle(
                        color = ColorProvider(if (analytics.dailyReturnPct >= 0.0) AppleGreen else AppleRed),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                    ),
                )
            }

            // 3. Hero chart (shorter when height < 260dp so multiple funds fit immediately below)
            Image(
                provider = ImageProvider(heroBitmap),
                contentDescription = "Evolución $title",
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .height(if (compactHeaderChart) 40.dp else 52.dp)
                    .padding(top = 2.dp)
                    .clickable(actionStartActivity(openIntent)),
            )

            // 4. Timeframe bar
            Box(modifier = GlanceModifier.fillMaxWidth().padding(top = 3.dp, bottom = 4.dp)) {
                RangeBar(ranges = ranges, active = range)
            }

            // 5. Native scrollable fund list (all funds sorted by target weight descending)
            LazyColumn(
                modifier = GlanceModifier.fillMaxWidth().defaultWeight(),
            ) {
                items(
                    items = analytics.funds,
                    itemId = { (it.id.hashCode().toLong() and 0x7FFFFFFFL) + 1L },
                ) { f ->
                    Column(modifier = GlanceModifier.fillMaxWidth()) {
                        if (f.id != firstId) {
                            Box(modifier = GlanceModifier.fillMaxWidth().height(1.dp).background(DividerColor)) {}
                        }
                        FundRow(
                            fund = f,
                            showEur = showEur,
                            spark = if (showSparklines) sparklines[f.id] else null,
                            openIntent = openIntent,
                        )
                    }
                }
            }
        }
    }

    @Composable
    private fun NarrowFundRow(
        fund: FundAnalytics,
        showEur: Boolean,
        openIntent: Intent,
    ) {
        val isPos = fund.periodReturnPct >= -0.0005
        val rightTop = if (showEur && fund.valueEur != null) {
            Formatters.formatEurES(fund.valueEur, decimals = 0)
        } else {
            Formatters.formatWeightES(fund.targetWeight, decimals = 1)
        }
        Row(
            modifier = GlanceModifier
                .fillMaxWidth()
                .padding(vertical = 3.dp)
                .clickable(actionStartActivity(openIntent)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(
                    text = fund.shortName,
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 10.sp, fontWeight = FontWeight.Medium),
                    maxLines = 1,
                )
                Text(
                    text = rightTop,
                    style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 8.5.sp),
                    maxLines = 1,
                )
            }
            Box(
                modifier = GlanceModifier
                    .background(if (isPos) AppleGreenSolid else AppleRedSolid)
                    .cornerRadius(6.dp)
                    .padding(horizontal = 4.dp, vertical = 1.dp),
            ) {
                Text(
                    text = Formatters.formatPercentES(fund.periodReturnPct),
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 8.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
            }
        }
    }

    @Composable
    private fun FundRow(
        fund: FundAnalytics,
        showEur: Boolean,
        spark: android.graphics.Bitmap?,
        openIntent: Intent,
    ) {
        val isPos = fund.periodReturnPct >= -0.0005
        val rightTop = if (showEur && fund.valueEur != null) {
            Formatters.formatEurES(fund.valueEur, decimals = 0)
        } else {
            Formatters.formatWeightES(fund.targetWeight, decimals = 1)
        }

        Row(
            modifier = GlanceModifier
                .fillMaxWidth()
                .padding(vertical = 3.dp)
                .clickable(actionStartActivity(openIntent)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(
                    text = fund.shortName,
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 11.sp, fontWeight = FontWeight.Medium),
                    maxLines = 1,
                )
                Text(
                    text = fund.category,
                    style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 8.5.sp),
                    maxLines = 1,
                )
            }
            if (spark != null) {
                Image(
                    provider = ImageProvider(spark),
                    contentDescription = fund.shortName,
                    modifier = GlanceModifier.width(46.dp).height(17.dp),
                )
                Spacer(GlanceModifier.width(5.dp))
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = rightTop,
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 10.5.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
                Box(
                    modifier = GlanceModifier
                        .background(if (isPos) AppleGreenSolid else AppleRedSolid)
                        .cornerRadius(6.dp)
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = Formatters.formatPercentES(fund.periodReturnPct),
                        style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 8.5.sp, fontWeight = FontWeight.Bold),
                        maxLines = 1,
                    )
                }
            }
        }
    }

    @Composable
    private fun ActionPill(
        label: String,
        compact: Boolean = false,
        onClick: androidx.glance.action.Action,
    ) {
        Box(
            modifier = GlanceModifier
                .background(SurfacePill)
                .cornerRadius(if (compact) 7.dp else 8.dp)
                .padding(horizontal = if (compact) 5.dp else 7.dp, vertical = if (compact) 1.dp else 2.dp)
                .clickable(onClick),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = label,
                style = TextStyle(
                    color = ColorProvider(TextPrimary),
                    fontSize = if (compact) 10.sp else 11.sp,
                    fontWeight = FontWeight.Bold,
                ),
            )
        }
    }

    @Composable
    private fun RangeBar(
        ranges: List<String>,
        active: String,
        compact: Boolean = false,
    ) {
        Row(
            modifier = GlanceModifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ranges.forEach { r ->
                val selected = r == active
                Box(
                    modifier = GlanceModifier
                        .defaultWeight()
                        .background(if (selected) SurfacePill else Color.Transparent)
                        .cornerRadius(6.dp)
                        .padding(vertical = if (compact) 1.dp else 2.dp)
                        .clickable(
                            actionRunCallback<SelectRangeAction>(
                                actionParametersOf(PARAM_RANGE_KEY to r),
                            ),
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = r,
                        style = TextStyle(
                            color = ColorProvider(if (selected) TextPrimary else TextSecondary),
                            fontSize = if (compact) 9.sp else 10.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                        ),
                    )
                }
            }
        }
    }
}
