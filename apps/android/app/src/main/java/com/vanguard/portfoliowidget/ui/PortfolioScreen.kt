package com.vanguard.portfoliowidget.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBackIosNew
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vanguard.portfoliowidget.domain.ALL_PORTFOLIOS_ID
import com.vanguard.portfoliowidget.domain.AssetHoldingConfig
import com.vanguard.portfoliowidget.domain.CustomFactsheetOverride
import com.vanguard.portfoliowidget.domain.ExternalHoldingsData
import com.vanguard.portfoliowidget.domain.FactsheetAnalytics
import com.vanguard.portfoliowidget.domain.Formatters
import com.vanguard.portfoliowidget.domain.FundAnalytics
import com.vanguard.portfoliowidget.domain.FundCatalog
import com.vanguard.portfoliowidget.domain.FundSparklinePoint
import com.vanguard.portfoliowidget.domain.PortfolioAnalytics
import com.vanguard.portfoliowidget.domain.TIME_RANGES
import kotlinx.coroutines.launch

private sealed interface FactsheetTarget {
    data object Portfolio : FactsheetTarget
    data class Fund(val holdingId: String) : FactsheetTarget
}

@Composable
fun PortfolioScreen(
    state: AppUiState,
    onSelectPortfolio: (String) -> Unit,
    onSelectRange: (String) -> Unit,
    onToggleMode: () -> Unit,
    onRefresh: () -> Unit,
    onOpenSettings: () -> Unit,
    onSelectFund: (String) -> Unit,
    onClearFund: () -> Unit,
    onFetchAssetHoldings: suspend (String, String, String?, String?, Boolean) -> ExternalHoldingsData,
    onSaveCustomFactsheet: (String, CustomFactsheetOverride?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var menuExpanded by remember { mutableStateOf(false) }
    var scrub by remember(state.activeRange, state.selectedAssetId) { mutableStateOf<ScrubState?>(null) }
    var factsheetTarget by remember { mutableStateOf<FactsheetTarget?>(null) }
    var externalHoldings by remember { mutableStateOf<Map<String, ExternalHoldingsData>>(emptyMap()) }
    var loadingHoldings by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    val eff = PortfolioAnalytics.resolveEffectivePortfolio(state.config, seriesMap = state.seriesMap)
    val analytics = state.analytics
    val selectedFund = analytics?.funds?.firstOrNull { it.id == state.selectedAssetId }
    val showEur = state.displayMode == "eur" && analytics?.hasRealPositions == true

    suspend fun loadHoldingsFor(targets: List<AssetHoldingConfig>, forceRefresh: Boolean) {
        val needed = targets.filter { h ->
            val hasCatalog = FundCatalog.getByIsin(h.isin) != null
            if (hasCatalog) return@filter false
            if (forceRefresh) return@filter true
            val hasCustom = h.customFactsheet?.let {
                it.topHoldings.isNotEmpty() || it.sectors.isNotEmpty() || it.markets.isNotEmpty()
            } == true
            if (hasCustom) return@filter false
            !externalHoldings.containsKey(h.id) && !externalHoldings.containsKey(h.symbol)
        }
        if (needed.isEmpty()) return
        loadingHoldings = true
        try {
            val updates = mutableMapOf<String, ExternalHoldingsData>()
            for (h in needed) {
                val res = runCatching {
                    onFetchAssetHoldings(h.symbol, h.name, h.isin, h.ftSymbol, forceRefresh)
                }.getOrNull()
                if (res != null) {
                    updates[h.id] = res
                    updates[h.symbol] = res
                }
            }
            if (updates.isNotEmpty()) {
                externalHoldings = externalHoldings + updates
            }
        } finally {
            loadingHoldings = false
        }
    }

    LaunchedEffect(factsheetTarget, eff.id) {
        when (val t = factsheetTarget) {
            is FactsheetTarget.Portfolio -> loadHoldingsFor(eff.entry.funds, forceRefresh = false)
            is FactsheetTarget.Fund -> eff.entry.funds.firstOrNull { it.id == t.holdingId }?.let {
                loadHoldingsFor(listOf(it), forceRefresh = false)
            }
            null -> {}
        }
    }

    val chartPoints = remember(analytics, selectedFund) {
        when {
            analytics == null -> emptyList()
            selectedFund != null -> selectedFund.sparkline.map {
                ChartPointDatum(
                    date = it.date,
                    returnPct = it.returnPct,
                    eurValue = if (selectedFund.shares > 0) selectedFund.shares * it.nav else null,
                    navValue = it.nav,
                )
            }
            else -> analytics.chartPoints.map {
                ChartPointDatum(
                    date = it.date,
                    returnPct = it.returnPct,
                    indexValue = it.indexValue,
                    eurValue = it.eurValue,
                    navValue = null,
                )
            }
        }
    }

    val activeReturn = selectedFund?.periodReturnPct ?: (analytics?.periodReturnPct ?: 0.0)
    val activeDaily = selectedFund?.dailyReturnPct ?: (analytics?.dailyReturnPct ?: 0.0)
    val isPos = when (val s = scrub) {
        is ScrubState.Range -> s.isPositive
        is ScrubState.Point -> s.datum.returnPct >= -0.0005
        null -> activeReturn >= -0.0005
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(OledColors.Black)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp, vertical = 14.dp),
    ) {
        // Top bar
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (selectedFund != null) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .clickable {
                            scrub = null
                            onClearFund()
                        },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        Icons.Rounded.ArrowBackIosNew,
                        contentDescription = "Volver",
                        tint = OledColors.TextSecondary,
                        modifier = Modifier.size(16.dp),
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = selectedFund.shortName,
                        color = OledColors.TextPrimary,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            } else {
                Box(modifier = Modifier.weight(1f)) {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(enabled = state.config.portfolios.size > 1) { menuExpanded = true }
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = eff.name,
                            modifier = Modifier.weight(1f, fill = false),
                            color = OledColors.TextPrimary,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (state.config.portfolios.size > 1) {
                            Icon(
                                Icons.Rounded.ArrowDropDown,
                                contentDescription = "Cambiar cartera",
                                tint = OledColors.TextSecondary,
                                modifier = Modifier.size(20.dp),
                            )
                        }
                        if (analytics?.weightedOcf != null) {
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = "TER ${if (analytics.weightedOcfPartial) "~" else ""}${Formatters.formatWeightES(analytics.weightedOcf, 2)}",
                                color = OledColors.TextSecondary,
                                fontSize = 10.5.sp,
                                maxLines = 1,
                            )
                        }
                        if (analytics != null) {
                            Spacer(Modifier.width(6.dp))
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(Color(0x1CFFFFFF))
                                    .border(0.5.dp, Color(0x28FFFFFF), RoundedCornerShape(999.dp))
                                    .clickable { factsheetTarget = FactsheetTarget.Portfolio }
                                    .padding(horizontal = 8.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = "Ficha",
                                    color = OledColors.TextPrimary,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                )
                            }
                        }
                    }

                    DropdownMenu(
                        expanded = menuExpanded,
                        onDismissRequest = { menuExpanded = false },
                        containerColor = OledColors.SurfaceHigh,
                    ) {
                        state.config.portfolios.forEach { p ->
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        p.name,
                                        color = if (eff.id == p.id) OledColors.Green else OledColors.TextPrimary,
                                        fontWeight = if (eff.id == p.id) FontWeight.Bold else FontWeight.Normal,
                                    )
                                },
                                onClick = {
                                    menuExpanded = false
                                    onSelectPortfolio(p.id)
                                },
                            )
                        }
                        HorizontalDivider(color = OledColors.Hairline)
                        DropdownMenuItem(
                            text = {
                                Text(
                                    "Todas las carteras",
                                    color = if (eff.id == ALL_PORTFOLIOS_ID) OledColors.Green else OledColors.TextPrimary,
                                    fontWeight = if (eff.id == ALL_PORTFOLIOS_ID) FontWeight.Bold else FontWeight.Normal,
                                )
                            },
                            onClick = {
                                menuExpanded = false
                                onSelectPortfolio(ALL_PORTFOLIOS_ID)
                            },
                        )
                    }
                }
            }

            IconButton(onClick = onToggleMode, modifier = Modifier.size(36.dp)) {
                Icon(
                    if (showEur) Icons.Rounded.Visibility else Icons.Rounded.VisibilityOff,
                    contentDescription = "Alternar € / %",
                    tint = if (showEur) OledColors.Green else OledColors.TextSecondary,
                    modifier = Modifier.size(20.dp),
                )
            }
            IconButton(onClick = onRefresh, enabled = !state.refreshing, modifier = Modifier.size(36.dp)) {
                Icon(
                    Icons.Rounded.Refresh,
                    contentDescription = "Actualizar datos",
                    tint = OledColors.TextSecondary,
                    modifier = Modifier.size(20.dp),
                )
            }
            Box {
                IconButton(onClick = onOpenSettings, modifier = Modifier.size(36.dp)) {
                    Icon(
                        Icons.Rounded.Settings,
                        contentDescription = "Ajustes",
                        tint = OledColors.TextSecondary,
                        modifier = Modifier.size(20.dp),
                    )
                }
                if (state.update.status == "available") {
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = 7.dp, end = 7.dp)
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(OledColors.Green),
                    )
                }
            }
        }

        if (analytics == null) {
            Spacer(Modifier.height(120.dp))
            Text(
                text = state.error ?: "Cargando posiciones…",
                color = OledColors.TextSecondary,
                modifier = Modifier.align(Alignment.CenterHorizontally),
            )
            return@Column
        }

        Spacer(Modifier.height(10.dp))

        // Hero KPI
        val activeHeroEur = selectedFund?.valueEur ?: analytics.totalValueEur
        val activeDeltaEur = selectedFund?.periodDeltaEur ?: analytics.periodDeltaEur
        val heroText: String
        val heroColor: Color
        val heroSub: String

        when (val s = scrub) {
            is ScrubState.Range -> {
                heroText = if (showEur && s.eurDelta != null) {
                    Formatters.formatEurES(s.eurDelta, decimals = 2, withSign = true)
                } else {
                    Formatters.formatPercentES(s.returnPct)
                }
                heroColor = if (s.isPositive) OledColors.Green else OledColors.Red
                heroSub = "${Formatters.formatPercentES(s.returnPct)} · ${Formatters.formatShortDateES(s.start.date)} → ${Formatters.formatShortDateES(s.end.date)}"
            }
            is ScrubState.Point -> {
                heroText = if (showEur && s.datum.eurValue != null) {
                    Formatters.formatEurES(s.datum.eurValue, decimals = 2)
                } else {
                    Formatters.formatPercentES(s.datum.returnPct)
                }
                heroColor = if (showEur) OledColors.TextPrimary else if (s.datum.returnPct >= 0) OledColors.Green else OledColors.Red
                heroSub = Formatters.formatFullDateES(s.datum.date)
            }
            null -> {
                heroText = if (showEur && activeHeroEur != null) {
                    Formatters.formatEurES(activeHeroEur, decimals = 2)
                } else {
                    Formatters.formatPercentES(activeReturn)
                }
                heroColor = if (showEur) OledColors.TextPrimary else if (activeReturn >= -0.0005) OledColors.Green else OledColors.Red
                heroSub = if (showEur && activeDeltaEur != null) {
                    "${Formatters.formatEurES(activeDeltaEur, decimals = 0, withSign = true)} (${Formatters.formatPercentES(activeReturn)}) · ${state.activeRange}"
                } else {
                    "${state.activeRange} · ${Formatters.formatShortDateES(analytics.lastNavDate)}"
                }
            }
        }

        Text(
            text = heroText,
            style = tabularStyle(TextStyle(fontSize = 38.sp, fontWeight = FontWeight.Bold, color = heroColor, letterSpacing = (-1).sp)),
            maxLines = 1,
        )
        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = heroSub,
                style = tabularStyle(TextStyle(fontSize = 12.5.sp, color = OledColors.TextSecondary)),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(OledColors.Surface)
                    .border(0.5.dp, OledColors.Hairline, RoundedCornerShape(999.dp))
                    .padding(horizontal = 9.dp, vertical = 3.dp),
            ) {
                Text(
                    text = "1D ${Formatters.formatPercentES(activeDaily)}",
                    style = tabularStyle(
                        TextStyle(
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (activeDaily >= -0.0005) OledColors.Green else OledColors.Red,
                        ),
                    ),
                )
            }
        }

        if (selectedFund == null && eff.isConsolidated && analytics.portfolioBreakdown.size > 1) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = analytics.portfolioBreakdown.joinToString(" · ") {
                    "${it.name} ${Formatters.formatWeightES(it.weightRatio, 1)}"
                },
                style = tabularStyle(TextStyle(fontSize = 10.5.sp, color = OledColors.TextTertiary)),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Spacer(Modifier.height(10.dp))

        // Interactive Google Finance drag chart
        InteractiveAreaChart(
            points = chartPoints,
            isPositive = isPos,
            onScrubChange = { scrub = it },
        )

        Spacer(Modifier.height(8.dp))

        // Range pills (7 options: 1S · 1M · 3M · YTD · 1A · 3A · 5A)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(OledColors.Surface)
                .padding(3.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            TIME_RANGES.forEach { r ->
                val selected = r == state.activeRange
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(7.dp))
                        .background(if (selected) Color(0x28FFFFFF) else Color.Transparent)
                        .clickable {
                            scrub = null
                            onSelectRange(r)
                        }
                        .padding(vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = r,
                        fontSize = 10.5.sp,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                        color = if (selected) OledColors.TextPrimary else OledColors.TextSecondary,
                        maxLines = 1,
                    )
                }
            }
        }

        // Selected fund detail bar
        if (selectedFund != null) {
            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(OledColors.Surface)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val infoParts = buildList {
                    if (showEur && selectedFund.valueEur != null) {
                        add("Pos. ${Formatters.formatEurES(selectedFund.valueEur, decimals = 2)}")
                    } else {
                        add("Peso ${Formatters.formatWeightES(selectedFund.targetWeight, 1)}")
                    }
                    add(selectedFund.isin ?: selectedFund.symbol)
                    if (!selectedFund.currency.equals("EUR", ignoreCase = true)) {
                        add("${selectedFund.currency}→EUR")
                    }
                    selectedFund.ocf?.let { add("OCF ${Formatters.formatWeightES(it, 2)}") }
                }.joinToString(" · ")

                Text(
                    text = infoParts,
                    modifier = Modifier.weight(1f),
                    style = tabularStyle(TextStyle(fontSize = 11.sp, color = OledColors.TextSecondary)),
                    maxLines = 2,
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "Ficha ›",
                    color = OledColors.Green,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clickable {
                        factsheetTarget = FactsheetTarget.Fund(selectedFund.id)
                    },
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        // Fund list (zero unit NAV prices; EUR position value or weight %)
        analytics.funds.forEachIndexed { idx, fund ->
            if (idx > 0) {
                HorizontalDivider(color = OledColors.Hairline, thickness = 0.5.dp)
            }
            FundListRow(
                fund = fund,
                showEur = showEur,
                selected = fund.id == state.selectedAssetId,
                onClick = { onSelectFund(fund.id) },
            )
        }

        Spacer(Modifier.height(14.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            val hiddenNote = if (analytics.hiddenCount > 0) " · ${analytics.hiddenCount} oculto(s)" else ""
            Text(
                text = "Cierre oficial · ${Formatters.formatShortDateES(analytics.lastNavDate)}$hiddenNote",
                fontSize = 11.sp,
                color = OledColors.TextTertiary,
            )
            Text(
                text = when (state.dataOrigin) {
                    "live" -> "Yahoo · EUR"
                    "cache" -> "Caché local"
                    else -> "Snapshot EUR"
                },
                fontSize = 11.sp,
                color = OledColors.TextTertiary,
            )
        }
        Spacer(Modifier.height(12.dp))
    }

    val activeTarget = factsheetTarget
    if (activeTarget != null && state.seriesMap.isNotEmpty()) {
        val targetHolding = (activeTarget as? FactsheetTarget.Fund)?.let { t ->
            eff.entry.funds.firstOrNull { it.id == t.holdingId }
        }
        val view = when (activeTarget) {
            is FactsheetTarget.Portfolio -> FactsheetAnalytics.buildPortfolioFactsheetView(
                title = eff.name,
                entry = eff.entry,
                analytics = analytics,
                seriesMap = state.seriesMap,
                externalHoldingsById = externalHoldings,
            )
            is FactsheetTarget.Fund -> targetHolding?.let { h ->
                FactsheetAnalytics.buildFundFactsheetView(
                    holding = h,
                    seriesMap = state.seriesMap,
                    externalHoldings = externalHoldings[h.id] ?: externalHoldings[h.symbol],
                )
            }
        }
        if (view != null) {
            FactsheetSheet(
                view = view,
                loadingHoldings = loadingHoldings,
                initialCustom = targetHolding?.customFactsheet,
                onRefreshHoldings = targetHolding?.let { h ->
                    {
                        scope.launch {
                            loadHoldingsFor(listOf(h), forceRefresh = true)
                        }
                    }
                },
                onSaveCustomFactsheet = targetHolding?.let { h ->
                    { override -> onSaveCustomFactsheet(h.id, override) }
                },
                onDismiss = { factsheetTarget = null },
            )
        }
    }
}

@Composable
private fun FundListRow(
    fund: FundAnalytics,
    showEur: Boolean,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val isPos = fund.periodReturnPct >= -0.0005
    val fxTag = if (!fund.currency.equals("EUR", ignoreCase = true)) " · ${fund.currency}→€" else ""
    val sub = if (showEur && fund.realWeight != null) {
        "${Formatters.formatWeightES(fund.realWeight, 1)} · ${fund.category}$fxTag"
    } else {
        "${fund.category}$fxTag"
    }
    val rightTop = if (showEur && fund.valueEur != null) {
        Formatters.formatEurES(fund.valueEur, decimals = 2)
    } else {
        Formatters.formatWeightES(fund.targetWeight, 1)
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(if (selected) Color(0x14FFFFFF) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(vertical = 12.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = fund.shortName,
                color = OledColors.TextPrimary,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = sub,
                style = tabularStyle(TextStyle(fontSize = 11.5.sp, color = OledColors.TextSecondary)),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        MiniSparkline(
            points = fund.sparkline,
            isPositive = isPos,
            modifier = Modifier
                .width(68.dp)
                .height(26.dp)
                .padding(horizontal = 4.dp),
        )

        Spacer(Modifier.width(8.dp))

        Column(horizontalAlignment = Alignment.End) {
            Text(
                text = rightTop,
                style = tabularStyle(TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.TextPrimary)),
            )
            Spacer(Modifier.height(3.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (isPos) OledColors.GreenSolid else OledColors.RedSolid)
                    .padding(horizontal = 7.dp, vertical = 2.dp),
            ) {
                Text(
                    text = Formatters.formatPercentES(fund.periodReturnPct),
                    style = tabularStyle(TextStyle(fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Color.White)),
                )
            }
        }
    }
}

@Composable
private fun MiniSparkline(
    points: List<FundSparklinePoint>,
    isPositive: Boolean,
    modifier: Modifier = Modifier,
) {
    val color = if (isPositive) OledColors.Green else OledColors.Red
    Canvas(modifier = modifier) {
        if (points.size < 2) return@Canvas
        val vals = points.map { it.returnPct }
        val minVal = minOf(vals.minOrNull() ?: 0.0, 0.0)
        val maxVal = maxOf(vals.maxOrNull() ?: 0.0, 0.0)
        val span = (maxVal - minVal).takeIf { it > 0.0001 } ?: 1.0
        val zeroY = ((maxVal - 0.0) / span).toFloat() * size.height
        drawLine(
            color = Color(0x28FFFFFF),
            start = Offset(0f, zeroY),
            end = Offset(size.width, zeroY),
            strokeWidth = 1.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 6f)),
        )
        val path = Path()
        points.forEachIndexed { idx, pt ->
            val x = (idx.toFloat() / (points.size - 1)) * size.width
            val y = ((maxVal - pt.returnPct) / span).toFloat() * size.height
            if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        drawPath(
            path = path,
            color = color,
            style = Stroke(width = 1.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
    }
}
