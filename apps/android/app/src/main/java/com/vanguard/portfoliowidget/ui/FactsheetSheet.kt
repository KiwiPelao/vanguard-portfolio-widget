package com.vanguard.portfoliowidget.ui

import androidx.compose.foundation.background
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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vanguard.portfoliowidget.domain.Formatters
import com.vanguard.portfoliowidget.domain.FundCatalog
import kotlin.math.abs

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FactsheetSheet(isin: String, onDismiss: () -> Unit) {
    val def = FundCatalog.getByIsin(isin) ?: return
    val fs = def.factsheet
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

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
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(def.shortName, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = OledColors.TextPrimary)
                Text(def.fullName, fontSize = 12.sp, color = OledColors.TextSecondary)
                Text("${def.isin} · ${fs.benchmark} · ${fs.asOfDate}", fontSize = 11.sp, color = OledColors.TextTertiary)
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                KpiCard("OCF / TER", Formatters.formatWeightES(fs.ocf, 2), Modifier.weight(1f))
                KpiCard("P/E", "${fs.pe}".replace(".", ","), Modifier.weight(1f))
                KpiCard("P/B", "${fs.pb}".replace(".", ","), Modifier.weight(1f))
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                KpiCard("ROE", "${fs.roe}%".replace(".", ","), Modifier.weight(1f))
                KpiCard("Posiciones", "${fs.holdingsCount}", Modifier.weight(1f))
                KpiCard("SRI", "${fs.sri}/7", Modifier.weight(1f))
            }

            SectionTitle("Top 10 posiciones (${fs.top10TotalPct}%)")
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val maxW = fs.topHoldings.maxOfOrNull { it.weightPct } ?: 1.0
                fs.topHoldings.forEach { item ->
                    BarRow(item.name, item.weightPct, maxW)
                }
            }

            SectionTitle("Sectores principales")
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val maxS = fs.sectors.maxOfOrNull { it.weightPct } ?: 1.0
                fs.sectors.forEach { item ->
                    BarRow(item.name, item.weightPct, maxS)
                }
            }

            SectionTitle("Rentabilidad anual (2017–2026)")
            val maxRet = fs.annualReturns.maxOfOrNull { abs(it.fundPct) }?.coerceAtLeast(1.0) ?: 1.0
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(100.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                fs.annualReturns.forEach { pt ->
                    val frac = (abs(pt.fundPct) / maxRet).toFloat().coerceIn(0.06f, 1f)
                    val color = if (pt.fundPct >= 0) OledColors.Green else OledColors.Red
                    Column(
                        modifier = Modifier.weight(1f),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Bottom,
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height((64f * frac).dp)
                                .clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp))
                                .background(color),
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(pt.year.toString().takeLast(2), fontSize = 9.sp, color = OledColors.TextTertiary)
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun KpiCard(label: String, value: String, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(OledColors.SurfaceHigh)
            .padding(10.dp),
    ) {
        Text(label, fontSize = 10.sp, color = OledColors.TextSecondary)
        Spacer(Modifier.height(2.dp))
        Text(
            value,
            style = tabularStyle(TextStyle(fontSize = 14.sp, fontWeight = FontWeight.Bold, color = OledColors.TextPrimary)),
        )
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text.uppercase(), fontSize = 11.sp, fontWeight = FontWeight.Bold, color = OledColors.TextSecondary)
}

@Composable
private fun BarRow(label: String, weightPct: Double, maxPct: Double) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            label,
            modifier = Modifier.weight(1f),
            fontSize = 12.sp,
            color = OledColors.TextPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Box(
            modifier = Modifier
                .width(72.dp)
                .height(5.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(OledColors.Hairline),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth((weightPct / maxPct).toFloat().coerceIn(0.03f, 1f))
                    .background(OledColors.Green),
            )
        }
        Text(
            Formatters.formatPercentES(weightPct, decimals = 1, withSign = false),
            style = tabularStyle(TextStyle(fontSize = 11.sp, color = OledColors.TextSecondary)),
        )
    }
}
