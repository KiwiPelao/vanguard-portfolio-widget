package com.vanguard.portfoliowidget.widget

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import com.vanguard.portfoliowidget.data.PortfolioRepository
import com.vanguard.portfoliowidget.domain.Formatters
import com.vanguard.portfoliowidget.domain.FundAnalytics
import com.vanguard.portfoliowidget.domain.PortfolioAnalytics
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
        val COMPACT_4X2 = DpSize(250.dp, 110.dp)
        val FULL_4X4 = DpSize(250.dp, 260.dp)
        const val EXTRA_PORTFOLIO_ID = "extra_portfolio_id"
    }

    override val sizeMode: SizeMode = SizeMode.Responsive(setOf(COMPACT_4X2, FULL_4X4))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val repo = PortfolioRepository(context)
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(id)
        val binding = repo.getWidgetBinding(appWidgetId)
        val cfg = repo.loadConfig()
        val eff = PortfolioAnalytics.resolveEffectivePortfolio(cfg, binding.portfolioId)

        val navOutcome = runCatching { repo.fetchNavHistory(forceRefresh = false, overrideConfig = cfg) }.getOrNull()
        val analytics = navOutcome?.let {
            runCatching { PortfolioAnalytics.computeForEntry(it.series, eff.entry, binding.range) }.getOrNull()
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

        val opacity = cfg.display.backgroundOpacity.coerceIn(0.65, 1.0).toFloat()
        val cardBg = OledBlack.copy(alpha = opacity)
        val openAppIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_PORTFOLIO_ID, eff.id)
        }

        provideContent {
            val isFull = LocalSize.current.height >= 220.dp
            if (analytics == null || heroBitmap == null) {
                EmptyWidgetCard(title = eff.name, bg = cardBg, openIntent = openAppIntent)
            } else if (isFull) {
                FullWidgetContent(
                    title = eff.name,
                    analytics = analytics,
                    mode = binding.mode,
                    range = binding.range,
                    heroBitmap = heroBitmap,
                    sparklines = sparklines,
                    bg = cardBg,
                    openIntent = openAppIntent,
                )
            } else {
                CompactWidgetContent(
                    title = eff.name,
                    analytics = analytics,
                    mode = binding.mode,
                    range = binding.range,
                    heroBitmap = heroBitmap,
                    bg = cardBg,
                    openIntent = openAppIntent,
                )
            }
        }
    }

    private fun formatTerLabel(analytics: PortfolioSummaryAnalytics): String? =
        analytics.weightedOcf?.let {
            "TER ${if (analytics.weightedOcfPartial) "~" else ""}${Formatters.formatWeightES(it, 2)}"
        }

    @Composable
    private fun EmptyWidgetCard(title: String, bg: Color, openIntent: Intent) {
        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(22.dp)
                .padding(14.dp)
                .clickable(actionStartActivity(openIntent)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(text = title, style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 14.sp, fontWeight = FontWeight.Bold))
            Spacer(GlanceModifier.height(4.dp))
            Text(
                text = "Toca para cargar cotizaciones…",
                style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 12.sp),
            )
        }
    }

    @Composable
    private fun CompactWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        range: String,
        heroBitmap: android.graphics.Bitmap,
        bg: Color,
        openIntent: Intent,
    ) {
        val showEur = mode == "eur" && analytics.hasRealPositions && analytics.totalValueEur != null
        val isPos = analytics.periodReturnPct >= -0.0005
        val primaryText = if (showEur && analytics.totalValueEur != null) {
            Formatters.formatEurES(analytics.totalValueEur, decimals = 0)
        } else {
            Formatters.formatPercentES(analytics.periodReturnPct)
        }
        val primaryColor = if (showEur) TextPrimary else if (isPos) AppleGreen else AppleRed
        val terLabel = formatTerLabel(analytics)

        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(bg)
                .cornerRadius(22.dp)
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openIntent)),
                    style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 13.sp, fontWeight = FontWeight.Bold),
                    maxLines = 1,
                )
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
                    .padding(top = 4.dp, bottom = 4.dp)
                    .clickable(actionStartActivity(openIntent)),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = GlanceModifier.defaultWeight()) {
                    Text(
                        text = primaryText,
                        style = TextStyle(color = ColorProvider(primaryColor), fontSize = 24.sp, fontWeight = FontWeight.Bold),
                        maxLines = 1,
                    )
                    Text(
                        text = "1D ${Formatters.formatPercentES(analytics.dailyReturnPct)} · ${terLabel ?: Formatters.formatShortDateES(analytics.lastNavDate)}",
                        style = TextStyle(color = ColorProvider(TextSecondary), fontSize = 10.sp),
                        maxLines = 1,
                    )
                }
                Box(
                    modifier = GlanceModifier.width(120.dp).height(46.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Image(
                        provider = ImageProvider(heroBitmap),
                        contentDescription = "Gráfico $title",
                        modifier = GlanceModifier.fillMaxSize(),
                    )
                }
            }

            RangeBar(ranges = listOf("1M", "YTD", "1A"), active = range)
        }
    }

    @Composable
    private fun FullWidgetContent(
        title: String,
        analytics: PortfolioSummaryAnalytics,
        mode: String,
        range: String,
        heroBitmap: android.graphics.Bitmap,
        sparklines: Map<String, android.graphics.Bitmap>,
        bg: Color,
        openIntent: Intent,
    ) {
        val showEur = mode == "eur" && analytics.hasRealPositions && analytics.totalValueEur != null
        val isPos = analytics.periodReturnPct >= -0.0005
        val primaryText = if (showEur && analytics.totalValueEur != null) {
            Formatters.formatEurES(analytics.totalValueEur, decimals = 2)
        } else {
            Formatters.formatPercentES(analytics.periodReturnPct)
        }
        val primaryColor = if (showEur) TextPrimary else if (isPos) AppleGreen else AppleRed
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

            // 3. Hero chart (compact height so 5-6 funds fit immediately below)
            Image(
                provider = ImageProvider(heroBitmap),
                contentDescription = "Evolución $title",
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .padding(top = 2.dp)
                    .clickable(actionStartActivity(openIntent)),
            )

            // 4. Timeframe bar
            Box(modifier = GlanceModifier.fillMaxWidth().padding(top = 3.dp, bottom = 4.dp)) {
                RangeBar(ranges = listOf("1M", "YTD", "1A", "3A"), active = range)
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
                        FundRow(fund = f, showEur = showEur, spark = sparklines[f.id], openIntent = openIntent)
                    }
                }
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
                    modifier = GlanceModifier.width(48.dp).height(18.dp),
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
    private fun ActionPill(label: String, onClick: androidx.glance.action.Action) {
        Box(
            modifier = GlanceModifier
                .background(SurfacePill)
                .cornerRadius(8.dp)
                .padding(horizontal = 7.dp, vertical = 2.dp)
                .clickable(onClick),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = label,
                style = TextStyle(color = ColorProvider(TextPrimary), fontSize = 11.sp, fontWeight = FontWeight.Bold),
            )
        }
    }

    @Composable
    private fun RangeBar(ranges: List<String>, active: String) {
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
                        .padding(vertical = 2.dp)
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
                            fontSize = 10.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                        ),
                    )
                }
            }
        }
    }
}
