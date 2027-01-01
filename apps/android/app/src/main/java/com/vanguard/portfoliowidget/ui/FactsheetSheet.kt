package com.vanguard.portfoliowidget.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vanguard.portfoliowidget.domain.CustomFactsheetOverride
import com.vanguard.portfoliowidget.domain.FactsheetAnalytics
import com.vanguard.portfoliowidget.domain.Formatters
import com.vanguard.portfoliowidget.domain.ResolvedFactsheetView
import java.time.LocalDate
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

private fun fmtSigned(valNum: Double?, suffix: String = "%", decimals: Int = 1): String {
    if (valNum == null || !valNum.isFinite()) return "—"
    val sign = if (valNum > 0) "+" else ""
    return "$sign${String.format(Locale.forLanguageTag("es-ES"), "%.${decimals}f", valNum)}$suffix"
}

private fun fmtPlain(valNum: Double?, suffix: String = "", decimals: Int = 2): String {
    if (valNum == null || !valNum.isFinite()) return "—"
    return "${String.format(Locale.forLanguageTag("es-ES"), "%.${decimals}f", valNum)}$suffix"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FactsheetSheet(
    view: ResolvedFactsheetView,
    loadingHoldings: Boolean = false,
    initialCustom: CustomFactsheetOverride? = null,
    onRefreshHoldings: (() -> Unit)? = null,
    onSaveCustomFactsheet: ((CustomFactsheetOverride?) -> Unit)? = null,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var editing by remember { mutableStateOf(false) }
    var holdingsText by remember { mutableStateOf("") }
    var sectorsText by remember { mutableStateOf("") }
    var marketsText by remember { mutableStateOf("") }
    var peInput by remember { mutableStateOf("") }
    var divInput by remember { mutableStateOf("") }
    var sriInput by remember { mutableStateOf("") }

    LaunchedEffect(view.title, initialCustom, view.topHoldings.size, view.sectors.size, view.markets.size) {
        holdingsText = FactsheetAnalytics.formatManualWeightsText(initialCustom?.topHoldings ?: view.topHoldings)
        sectorsText = FactsheetAnalytics.formatManualWeightsText(initialCustom?.sectors ?: view.sectors)
        marketsText = FactsheetAnalytics.formatManualWeightsText(initialCustom?.markets ?: view.markets)
        peInput = (initialCustom?.pe ?: view.pe)?.toString().orEmpty()
        divInput = (initialCustom?.dividendYield ?: view.dividendYield)?.toString().orEmpty()
        sriInput = (initialCustom?.sri ?: view.sri)?.toString().orEmpty()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = OledColors.Surface,
        contentColor = OledColors.TextPrimary,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    text = "${view.title} · Ficha",
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold,
                    color = OledColors.TextPrimary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(view.subtitle, fontSize = 12.sp, color = OledColors.TextSecondary)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = view.metaLine,
                        fontSize = 11.sp,
                        color = OledColors.TextTertiary,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (view.kind == "portfolio" && view.coveragePct < 100) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(Color(0x28FF9F0A))
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = "Cobertura ${view.coveragePct}%",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Color(0xFFFF9F0A),
                            )
                        }
                    }
                }
            }

            // KPI Grid (2 rows x 3 cards)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    KpiCard(
                        "TER / OCF",
                        view.ocf?.let { "${if (view.ocfPartial) "~" else ""}${Formatters.formatWeightES(it, 2)}" } ?: "—",
                        Modifier.weight(1f),
                    )
                    KpiCard("Riesgo SRI", view.sri?.let { "$it / 7" } ?: "—", Modifier.weight(1f))
                    KpiCard("Acciones", view.holdingsCount?.toString() ?: "—", Modifier.weight(1f))
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    KpiCard("P/E", view.pe?.let { "${fmtPlain(it, "", 1)}x" } ?: "—", Modifier.weight(1f))
                    KpiCard("ROE", view.roe?.let { Formatters.formatPercentES(it, decimals = 1, withSign = false) } ?: "—", Modifier.weight(1f))
                    KpiCard("Dividendo", view.dividendYield?.let { Formatters.formatPercentES(it, decimals = 1, withSign = false) } ?: "—", Modifier.weight(1f))
                }
            }

            // 4x4 Risk & Return Table (1A / 3A / 5A / 10A)
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                SectionTitle("Rentabilidad y riesgo (EUR)")
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(OledColors.SurfaceHigh)
                        .border(0.5.dp, OledColors.Hairline, RoundedCornerShape(10.dp)),
                ) {
                    RiskTableRow(
                        label = "Métrica",
                        values = view.horizons.map { it.horizon to OledColors.TextTertiary },
                        isHeader = true,
                    )
                    HorizontalDivider(color = OledColors.Hairline, thickness = 0.5.dp)
                    RiskTableRow(
                        label = "Rent. anual.",
                        values = view.horizons.map { h ->
                            val c = when {
                                h.annualizedReturnPct == null -> OledColors.TextPrimary
                                h.annualizedReturnPct >= 0.0 -> OledColors.Green
                                else -> OledColors.Red
                            }
                            fmtSigned(h.annualizedReturnPct, "%", 1) to c
                        },
                    )
                    HorizontalDivider(color = OledColors.Hairline, thickness = 0.5.dp)
                    RiskTableRow(
                        label = "Volatilidad",
                        values = view.horizons.map { fmtPlain(it.volatilityPct, "%", 1) to OledColors.TextPrimary },
                    )
                    HorizontalDivider(color = OledColors.Hairline, thickness = 0.5.dp)
                    RiskTableRow(
                        label = "Sharpe",
                        values = view.horizons.map { fmtPlain(it.sharpeRatio, "", 2) to OledColors.TextPrimary },
                    )
                    HorizontalDivider(color = OledColors.Hairline, thickness = 0.5.dp)
                    RiskTableRow(
                        label = "Beta",
                        values = view.horizons.map { fmtPlain(it.beta, "", 2) to OledColors.TextPrimary },
                    )
                }
                Text(
                    "Rf 2,0% (€STR) · Beta vs MSCI World EUR (EUNL/IWDA)",
                    fontSize = 10.sp,
                    color = OledColors.TextTertiary,
                )
            }

            // Diverging 10-year Annual Returns Chart (positive green UP, negative red DOWN from 0% line)
            if (view.annualReturns.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    SectionTitle("Rentabilidad anual (últimos 10 años, EUR)")
                    val maxAbs = view.annualReturns.maxOfOrNull { abs(it.returnPct) }?.coerceAtLeast(1.0) ?: 1.0
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(116.dp),
                        horizontalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        view.annualReturns.forEach { item ->
                            val isPos = item.returnPct >= 0.0
                            val barFrac = (abs(item.returnPct) / maxAbs).toFloat().coerceIn(0.06f, 0.72f)
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                // Upper half (positive bars growing up from 0% baseline)
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .weight(1f),
                                    verticalArrangement = Arrangement.Bottom,
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    if (isPos) {
                                        Text(
                                            text = "${item.returnPct.roundToInt()}",
                                            style = tabularStyle(TextStyle(fontSize = 8.sp, color = OledColors.Green, fontWeight = FontWeight.SemiBold)),
                                            maxLines = 1,
                                        )
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth(0.76f)
                                                .fillMaxHeight(barFrac)
                                                .clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp))
                                                .background(OledColors.Green),
                                        )
                                    }
                                }
                                // 0% baseline
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(1.dp)
                                        .background(Color(0x40FFFFFF)),
                                )
                                // Lower half (negative bars growing down from 0% baseline)
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .weight(1f),
                                    verticalArrangement = Arrangement.Top,
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    if (!isPos) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth(0.76f)
                                                .fillMaxHeight(barFrac)
                                                .clip(RoundedCornerShape(bottomStart = 3.dp, bottomEnd = 3.dp))
                                                .background(OledColors.Red),
                                        )
                                        Text(
                                            text = "${item.returnPct.roundToInt()}",
                                            style = tabularStyle(TextStyle(fontSize = 8.sp, color = OledColors.Red, fontWeight = FontWeight.SemiBold)),
                                            maxLines = 1,
                                        )
                                    }
                                }
                                Spacer(Modifier.height(2.dp))
                                Text(
                                    text = item.year.toString().takeLast(2),
                                    style = tabularStyle(TextStyle(fontSize = 8.5.sp, color = OledColors.TextTertiary)),
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }

            if (loadingHoldings) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(OledColors.SurfaceHigh)
                        .padding(10.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "Cargando posiciones y sectores desde Financial Times…",
                        fontSize = 11.sp,
                        color = OledColors.TextSecondary,
                    )
                }
            }

            if (view.topHoldings.isNotEmpty()) {
                val pctSuffix = view.top10TotalPct?.let {
                    " (${Formatters.formatPercentES(it, decimals = 1, withSign = false)} del total)"
                }.orEmpty()
                SectionTitle("Top 10 posiciones$pctSuffix")
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    val maxW = view.topHoldings.maxOfOrNull { it.weightPct }?.coerceAtLeast(1.0) ?: 1.0
                    view.topHoldings.forEach { item ->
                        BarRow(item.name, item.weightPct, maxW, OledColors.Green)
                    }
                }
            }

            if (view.sectors.isNotEmpty()) {
                SectionTitle("Exposición sectorial (GICS)")
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    val maxS = view.sectors.maxOfOrNull { it.weightPct }?.coerceAtLeast(1.0) ?: 1.0
                    view.sectors.take(6).forEach { item ->
                        BarRow(item.name, item.weightPct, maxS, Color(0xB3FFFFFF))
                    }
                }
            }

            if (view.markets.isNotEmpty()) {
                SectionTitle("Exposición geográfica")
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    val maxM = view.markets.maxOfOrNull { it.weightPct }?.coerceAtLeast(1.0) ?: 1.0
                    view.markets.take(6).forEach { item ->
                        BarRow(item.name, item.weightPct, maxM, Color(0xFF64D2FF))
                    }
                }
            }

            if (view.kind == "fund" && (onSaveCustomFactsheet != null || onRefreshHoldings != null)) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        if (onSaveCustomFactsheet != null) {
                            OutlinedButton(onClick = { editing = !editing }) {
                                Text(
                                    if (editing) "Ocultar editor" else "Editar / Importar",
                                    color = OledColors.TextPrimary,
                                    fontSize = 11.sp,
                                )
                            }
                        }
                        if (onRefreshHoldings != null) {
                            OutlinedButton(enabled = !loadingHoldings, onClick = onRefreshHoldings) {
                                Text(
                                    if (loadingHoldings) "Cargando…" else "Recargar FT",
                                    color = OledColors.TextPrimary,
                                    fontSize = 11.sp,
                                )
                            }
                        }
                        if (view.hasCustomOverride && onSaveCustomFactsheet != null) {
                            OutlinedButton(
                                onClick = {
                                    onSaveCustomFactsheet(null)
                                    editing = false
                                },
                            ) {
                                Text("Auto", color = OledColors.Green, fontSize = 11.sp)
                            }
                        }
                    }

                    if (editing && onSaveCustomFactsheet != null) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(OledColors.SurfaceHigh)
                                .border(0.5.dp, OledColors.Hairline, RoundedCornerShape(10.dp))
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                "Una línea por entrada: Nombre; 8,5%",
                                fontSize = 10.5.sp,
                                color = OledColors.TextSecondary,
                            )
                            OutlinedTextField(
                                value = holdingsText,
                                onValueChange = { holdingsText = it },
                                label = { Text("Top 10 posiciones", fontSize = 11.sp) },
                                minLines = 3,
                                maxLines = 6,
                                modifier = Modifier.fillMaxWidth(),
                                colors = oledFieldColors(),
                            )
                            OutlinedTextField(
                                value = sectorsText,
                                onValueChange = { sectorsText = it },
                                label = { Text("Sectores", fontSize = 11.sp) },
                                minLines = 3,
                                maxLines = 5,
                                modifier = Modifier.fillMaxWidth(),
                                colors = oledFieldColors(),
                            )
                            OutlinedTextField(
                                value = marketsText,
                                onValueChange = { marketsText = it },
                                label = { Text("Geografía", fontSize = 11.sp) },
                                minLines = 2,
                                maxLines = 4,
                                modifier = Modifier.fillMaxWidth(),
                                colors = oledFieldColors(),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedTextField(
                                    value = peInput,
                                    onValueChange = { peInput = it },
                                    label = { Text("P/E", fontSize = 10.sp) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                    colors = oledFieldColors(),
                                )
                                OutlinedTextField(
                                    value = divInput,
                                    onValueChange = { divInput = it },
                                    label = { Text("Div. %", fontSize = 10.sp) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                    colors = oledFieldColors(),
                                )
                                OutlinedTextField(
                                    value = sriInput,
                                    onValueChange = { sriInput = it },
                                    label = { Text("SRI 1-7", fontSize = 10.sp) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f),
                                    colors = oledFieldColors(),
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.End,
                            ) {
                                OutlinedButton(onClick = { editing = false }) {
                                    Text("Cancelar", color = OledColors.TextSecondary, fontSize = 11.5.sp)
                                }
                                Spacer(Modifier.width(8.dp))
                                Button(
                                    onClick = {
                                        val top = FactsheetAnalytics.parseManualWeightsText(holdingsText)
                                        val sec = FactsheetAnalytics.parseManualWeightsText(sectorsText)
                                        val mkt = FactsheetAnalytics.parseManualWeightsText(marketsText)
                                        val pe = peInput.replace(",", ".").toDoubleOrNull()?.takeIf { it > 0.0 }
                                        val dv = divInput.replace(",", ".").toDoubleOrNull()?.takeIf { it >= 0.0 }
                                        val sri = sriInput.toIntOrNull()?.takeIf { it in 1..7 }
                                        val totalTop = top.take(10).takeIf { it.isNotEmpty() }
                                            ?.sumOf { it.weightPct }
                                            ?.let { (it * 10.0).roundToInt() / 10.0 }
                                        onSaveCustomFactsheet(
                                            CustomFactsheetOverride(
                                                asOfDate = LocalDate.now().toString(),
                                                top10TotalPct = totalTop,
                                                topHoldings = top,
                                                sectors = sec,
                                                markets = mkt,
                                                pe = pe,
                                                dividendYield = dv,
                                                sri = sri,
                                                source = "manual",
                                            ),
                                        )
                                        editing = false
                                    },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = Color.White,
                                        contentColor = Color.Black,
                                    ),
                                ) {
                                    Text("Guardar en cartera", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun RiskTableRow(
    label: String,
    values: List<Pair<String, Color>>,
    isHeader: Boolean = false,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(if (isHeader) Color(0x0AFFFFFF) else Color.Transparent)
            .padding(horizontal = 8.dp, vertical = if (isHeader) 5.dp else 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            modifier = Modifier.weight(1.35f),
            fontSize = if (isHeader) 9.5.sp else 10.5.sp,
            fontWeight = if (isHeader) FontWeight.Bold else FontWeight.Normal,
            color = if (isHeader) OledColors.TextTertiary else OledColors.TextSecondary,
            maxLines = 1,
        )
        values.forEach { (txt, col) ->
            Text(
                text = txt,
                modifier = Modifier.weight(1f),
                textAlign = TextAlign.End,
                style = tabularStyle(
                    TextStyle(
                        fontSize = if (isHeader) 9.5.sp else 10.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = col,
                    ),
                ),
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun KpiCard(label: String, value: String, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(9.dp))
            .background(OledColors.SurfaceHigh)
            .padding(8.dp),
    ) {
        Text(label.uppercase(), fontSize = 9.sp, color = OledColors.TextSecondary, maxLines = 1)
        Spacer(Modifier.height(2.dp))
        Text(
            value,
            style = tabularStyle(TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Bold, color = OledColors.TextPrimary)),
            maxLines = 1,
        )
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text.uppercase(), fontSize = 10.5.sp, fontWeight = FontWeight.Bold, color = OledColors.TextSecondary)
}

@Composable
private fun BarRow(label: String, weightPct: Double, maxPct: Double, barColor: Color) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            label,
            modifier = Modifier.weight(1f),
            fontSize = 11.5.sp,
            color = Color(0xE0FFFFFF),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Box(
            modifier = Modifier
                .width(70.dp)
                .height(4.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(OledColors.Hairline),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth((weightPct / maxPct).toFloat().coerceIn(0.03f, 1f))
                    .background(barColor),
            )
        }
        Text(
            Formatters.formatPercentES(weightPct, decimals = 1, withSign = false),
            modifier = Modifier.width(42.dp),
            textAlign = TextAlign.End,
            style = tabularStyle(TextStyle(fontSize = 11.sp, color = OledColors.TextSecondary)),
            maxLines = 1,
        )
    }
}
