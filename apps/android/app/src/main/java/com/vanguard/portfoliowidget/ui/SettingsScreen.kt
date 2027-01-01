package com.vanguard.portfoliowidget.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBackIosNew
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vanguard.portfoliowidget.domain.ALL_PORTFOLIOS_ID
import com.vanguard.portfoliowidget.domain.AssetHoldingConfig
import com.vanguard.portfoliowidget.domain.AssetQuoteMeta
import com.vanguard.portfoliowidget.domain.AssetTerLookup
import com.vanguard.portfoliowidget.domain.ContributionsConfig
import com.vanguard.portfoliowidget.domain.Formatters
import com.vanguard.portfoliowidget.domain.PortfolioAnalytics
import com.vanguard.portfoliowidget.domain.PortfolioConfigV2
import com.vanguard.portfoliowidget.domain.PortfolioEntry
import com.vanguard.portfoliowidget.domain.TIME_RANGES
import com.vanguard.portfoliowidget.domain.YahooSearchHit
import com.vanguard.portfoliowidget.domain.createPortfolioEntry
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.util.Locale
import kotlin.math.abs

@Composable
fun SettingsScreen(
    state: AppUiState,
    appVersion: String,
    initialNavs: Map<String, Double>,
    onSearchAssets: suspend (String) -> List<YahooSearchHit>,
    onResolveAssetQuote: suspend (String) -> AssetQuoteMeta,
    onLookupAssetTer: suspend (String, String, String?, String?) -> AssetTerLookup,
    onExportJson: suspend () -> String,
    onImportJson: (String) -> Unit,
    onSaveConfig: (PortfolioConfigV2) -> Unit,
    onStartDriveSync: (String) -> Unit,
    onDriveResolutionResult: (android.content.Intent?) -> Unit,
    onConsumeDriveResolution: () -> Unit,
    onDisconnectDrive: () -> Unit,
    onCheckUpdate: () -> Unit,
    onOpenUpdate: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var tab by remember { mutableStateOf("positions") }
    var draft by remember(state.config) {
        mutableStateOf(
            state.config.copy(
                portfolios = state.config.portfolios.map { p ->
                    p.copy(funds = PortfolioAnalytics.sortHoldingsByWeight(p.funds))
                },
            ),
        )
    }
    var editingPfId by remember(state.config) {
        mutableStateOf(
            if (state.config.activePortfolioId != ALL_PORTFOLIOS_ID &&
                state.config.portfolios.any { it.id == state.config.activePortfolioId }
            ) {
                state.config.activePortfolioId
            } else {
                state.config.portfolios.first().id
            },
        )
    }
    var autoDistribute by remember { mutableStateOf(true) }
    var sharesSyncSeq by remember { mutableStateOf(0) }
    var normalizeSeq by remember { mutableStateOf(0) }
    var terSyncSeq by remember { mutableStateOf(0) }
    var terBusy by remember { mutableStateOf(false) }
    var localNavs by remember { mutableStateOf(initialNavs) }
    var searchDialogOpen by remember { mutableStateOf(false) }
    var newPfDialogOpen by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }

    // Android Google Play Services AuthorizationClient intent launcher
    val driveAuthLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartIntentSenderForResult(),
    ) { res ->
        onDriveResolutionResult(res.data)
    }

    LaunchedEffect(state.pendingDriveResolution) {
        val pi = state.pendingDriveResolution ?: return@LaunchedEffect
        driveAuthLauncher.launch(IntentSenderRequest.Builder(pi.intentSender).build())
        onConsumeDriveResolution()
    }

    // SAF Export/Import JSON launchers
    val exportLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/json"),
    ) { uri ->
        if (uri != null) {
            scope.launch {
                val json = onExportJson()
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(json.toByteArray(Charsets.UTF_8))
                }
                notice = "Copia portfolio.json exportada."
            }
        }
    }
    val importLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri != null) {
            scope.launch {
                val text = context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                if (!text.isNullOrBlank()) {
                    onImportJson(text)
                    notice = "Configuración importada correctamente."
                }
            }
        }
    }

    val activePf = draft.portfolios.firstOrNull { it.id == editingPfId } ?: draft.portfolios.first()
    val weightSumPct = activePf.funds.sumOf { it.targetWeight * 100.0 }
    val allValid = draft.portfolios.all { p ->
        p.funds.isNotEmpty() && abs(p.funds.sumOf { it.targetWeight * 100.0 } - 100.0) <= 0.15
    }

    fun updateActivePf(transform: (PortfolioEntry) -> PortfolioEntry) {
        draft = draft.copy(
            portfolios = draft.portfolios.map { if (it.id == activePf.id) transform(it) else it },
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(OledColors.Black)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        // Header
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack, modifier = Modifier.size(34.dp)) {
                Icon(Icons.Rounded.ArrowBackIosNew, contentDescription = "Volver", tint = OledColors.TextSecondary, modifier = Modifier.size(16.dp))
            }
            Column(modifier = Modifier.weight(1f)) {
                Text("Ajustes", color = OledColors.TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text("v$appVersion · portfolio.json v2", color = OledColors.TextSecondary, fontSize = 11.sp)
            }
            Button(
                onClick = {
                    val normalizedPortfolios = draft.portfolios.map { p ->
                        val sanitized = p.funds.map { f ->
                            f.copy(
                                shortName = f.shortName.trim().ifEmpty { f.symbol },
                                category = f.category.trim().ifEmpty { "Activo" },
                            )
                        }
                        val norm = PortfolioAnalytics.sortHoldingsByWeight(PortfolioAnalytics.normalizeWeights(sanitized))
                        val funds = if (p.id == activePf.id && autoDistribute && p.contributions.totalContributedEur > 0) {
                            PortfolioAnalytics.distributeSharesByWeights(p.contributions.totalContributedEur, norm, localNavs)
                        } else norm
                        p.copy(funds = funds)
                    }
                    onSaveConfig(draft.copy(portfolios = normalizedPortfolios))
                    onBack()
                },
                enabled = allValid,
                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black),
            ) {
                Text("Guardar", fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
        }

        Spacer(Modifier.height(10.dp))

        // 4 Tabs
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(OledColors.Surface)
                .padding(3.dp),
        ) {
            listOf(
                "positions" to "Posiciones",
                "appearance" to "Apariencia",
                "drive" to "Drive",
                "updates" to "Versión",
            ).forEach { (id, label) ->
                val active = tab == id
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(7.dp))
                        .background(if (active) Color(0x28FFFFFF) else Color.Transparent)
                        .clickable { tab = id }
                        .padding(vertical = 7.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label,
                        fontSize = 11.5.sp,
                        fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                        color = if (active) OledColors.TextPrimary else OledColors.TextSecondary,
                        maxLines = 1,
                    )
                }
            }
        }

        Spacer(Modifier.height(12.dp))

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            when (tab) {
                "positions" -> {
                    var pfMenu by remember { mutableStateOf(false) }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(modifier = Modifier.weight(1f)) {
                            OutlinedButton(
                                onClick = { pfMenu = true },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(activePf.name, color = OledColors.TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            DropdownMenu(expanded = pfMenu, onDismissRequest = { pfMenu = false }, containerColor = OledColors.SurfaceHigh) {
                                draft.portfolios.forEach { p ->
                                    DropdownMenuItem(
                                        text = { Text(p.name, color = OledColors.TextPrimary) },
                                        onClick = {
                                            editingPfId = p.id
                                            pfMenu = false
                                        },
                                    )
                                }
                            }
                        }
                        OutlinedButton(onClick = { newPfDialogOpen = true }) {
                            Text("+ Nueva", color = OledColors.TextPrimary, fontSize = 12.sp)
                        }
                        if (draft.portfolios.size > 1) {
                            IconButton(onClick = {
                                val rem = draft.portfolios.filter { it.id != activePf.id }
                                draft = draft.copy(
                                    activePortfolioId = if (draft.activePortfolioId == activePf.id) rem.first().id else draft.activePortfolioId,
                                    portfolios = rem,
                                )
                                editingPfId = rem.first().id
                            }) {
                                Icon(Icons.Rounded.DeleteOutline, contentDescription = "Eliminar cartera", tint = OledColors.Red)
                            }
                        }
                    }

                    OutlinedTextField(
                        value = activePf.name,
                        onValueChange = { next -> updateActivePf { it.copy(name = next.take(40)) } },
                        label = { Text("Nombre de la cartera") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        colors = oledFieldColors(),
                    )

                    DecimalInputField(
                        value = activePf.contributions.totalContributedEur,
                        decimals = 2,
                        syncKey = editingPfId,
                        label = "Capital total aportado (€)",
                        placeholder = "Ej. 25000",
                        modifier = Modifier.fillMaxWidth(),
                        onValueChange = { v ->
                            updateActivePf { p ->
                                val nextFunds = if (autoDistribute) {
                                    sharesSyncSeq++
                                    PortfolioAnalytics.distributeSharesByWeights(v, p.funds, localNavs)
                                } else p.funds
                                p.copy(contributions = ContributionsConfig(v), funds = nextFunds)
                            }
                        },
                    )

                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Activos (${activePf.funds.size})", color = OledColors.TextSecondary, fontSize = 12.sp)
                        val validW = abs(weightSumPct - 100.0) <= 0.15
                        Text(
                            Formatters.formatPercentES(weightSumPct, decimals = 1, withSign = false),
                            color = if (validW) OledColors.Green else OledColors.Red,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }

                    activePf.funds.forEachIndexed { idx, f ->
                        val nav = localNavs[f.id] ?: localNavs[f.symbol] ?: 0.0
                        val posEur = f.shares * nav
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(OledColors.Surface)
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.Top,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    OutlinedTextField(
                                        value = f.shortName,
                                        onValueChange = { next ->
                                            val safe = next.take(48)
                                            updateActivePf { p ->
                                                p.copy(funds = p.funds.mapIndexed { i, h -> if (i == idx) h.copy(shortName = safe) else h })
                                            }
                                        },
                                        label = { Text("Nombre visible", fontSize = 10.sp) },
                                        singleLine = true,
                                        textStyle = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = OledColors.TextPrimary),
                                        modifier = Modifier.fillMaxWidth(),
                                        colors = oledFieldColors(),
                                    )
                                    val fxNote = if (!f.currency.equals("EUR", ignoreCase = true)) " · ${f.currency}→€" else ""
                                    val metaTag = "$fxNote${if (posEur > 0) " · ${Formatters.formatEurES(posEur, decimals = 0)}" else ""}"
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        OutlinedTextField(
                                            value = f.category,
                                            onValueChange = { next ->
                                                val safe = next.take(48)
                                                updateActivePf { p ->
                                                    p.copy(funds = p.funds.mapIndexed { i, h -> if (i == idx) h.copy(category = safe) else h })
                                                }
                                            },
                                            label = { Text("Etiqueta / categoría", fontSize = 10.sp) },
                                            singleLine = true,
                                            textStyle = TextStyle(fontSize = 11.5.sp, color = OledColors.TextSecondary),
                                            modifier = Modifier.weight(1f),
                                            colors = oledFieldColors(),
                                        )
                                        if (metaTag.isNotEmpty()) {
                                            Text(
                                                text = metaTag.trimStart(' ', '·'),
                                                style = tabularStyle(TextStyle(fontSize = 10.sp, color = OledColors.TextTertiary)),
                                                maxLines = 1,
                                            )
                                        }
                                    }
                                }
                                if (activePf.funds.size > 1) {
                                    IconButton(
                                        onClick = {
                                            normalizeSeq++
                                            updateActivePf { p ->
                                                val rem = p.funds.filterIndexed { i, _ -> i != idx }
                                                val norm = PortfolioAnalytics.sortHoldingsByWeight(PortfolioAnalytics.normalizeWeights(rem))
                                                p.copy(
                                                    funds = if (autoDistribute && p.contributions.totalContributedEur > 0) {
                                                        sharesSyncSeq++
                                                        PortfolioAnalytics.distributeSharesByWeights(p.contributions.totalContributedEur, norm, localNavs)
                                                    } else norm,
                                                )
                                            }
                                        },
                                        modifier = Modifier.size(28.dp),
                                    ) {
                                        Icon(Icons.Rounded.Close, contentDescription = "Quitar", tint = OledColors.TextSecondary, modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                DecimalInputField(
                                    value = f.targetWeight * 100.0,
                                    decimals = 2,
                                    syncKey = "${activePf.id}-${f.id}-w-$normalizeSeq",
                                    label = "Peso %",
                                    modifier = Modifier.weight(1f),
                                    onValueChange = { rawW ->
                                        val w = rawW.coerceIn(0.0, 100.0) / 100.0
                                        updateActivePf { p ->
                                            val updated = p.funds.mapIndexed { i, h -> if (i == idx) h.copy(targetWeight = w) else h }
                                            val next = if (autoDistribute && p.contributions.totalContributedEur > 0) {
                                                sharesSyncSeq++
                                                PortfolioAnalytics.distributeSharesByWeights(p.contributions.totalContributedEur, updated, localNavs)
                                            } else updated
                                            p.copy(funds = next)
                                        }
                                    },
                                )
                                DecimalInputField(
                                    value = f.shares,
                                    decimals = 4,
                                    syncKey = "${activePf.id}-${f.id}-s-$sharesSyncSeq",
                                    label = "Particip.",
                                    modifier = Modifier.weight(1f),
                                    onValueChange = { s ->
                                        autoDistribute = false
                                        updateActivePf { p -> p.copy(funds = p.funds.mapIndexed { i, h -> if (i == idx) h.copy(shares = s) else h }) }
                                    },
                                )
                                OptionalDecimalInputField(
                                    value = f.ocf?.let { it * 100.0 },
                                    decimals = 2,
                                    syncKey = "${activePf.id}-${f.id}-t-$terSyncSeq",
                                    label = "TER %",
                                    placeholder = "—",
                                    modifier = Modifier.weight(0.85f),
                                    onValueChange = { rawTer ->
                                        val nextOcf = rawTer?.coerceIn(0.0, 20.0)?.div(100.0)
                                        updateActivePf { p -> p.copy(funds = p.funds.mapIndexed { i, h -> if (i == idx) h.copy(ocf = nextOcf) else h }) }
                                    },
                                )
                            }
                        }
                    }

                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { searchDialogOpen = true }) {
                                Text("+ Añadir fondo / ETF", color = OledColors.Green, fontSize = 12.sp)
                            }
                            if (activePf.funds.any { it.ocf == null }) {
                                OutlinedButton(
                                    enabled = !terBusy,
                                    onClick = {
                                        val pfId = activePf.id
                                        val missing = activePf.funds.filter { it.ocf == null }
                                        if (missing.isEmpty()) return@OutlinedButton
                                        terBusy = true
                                        notice = null
                                        scope.launch {
                                            val found = mutableMapOf<String, AssetTerLookup>()
                                            for (item in missing) {
                                                val res = runCatching {
                                                    onLookupAssetTer(item.symbol, item.name, item.isin, item.category)
                                                }.getOrNull()
                                                if (res != null && (res.ocf != null || res.isin != null || res.ftSymbol != null)) {
                                                    found[item.id] = res
                                                }
                                            }
                                            if (found.isNotEmpty()) {
                                                draft = draft.copy(
                                                    portfolios = draft.portfolios.map { p ->
                                                        if (p.id != pfId) p
                                                        else p.copy(
                                                            funds = p.funds.map { h ->
                                                                val hit = found[h.id] ?: return@map h
                                                                h.copy(
                                                                    ocf = h.ocf ?: hit.ocf,
                                                                    isin = h.isin ?: hit.isin,
                                                                    ftSymbol = h.ftSymbol ?: hit.ftSymbol,
                                                                )
                                                            },
                                                        )
                                                    },
                                                )
                                                terSyncSeq++
                                                val detectedCount = found.values.count { it.ocf != null }
                                                notice = if (detectedCount > 0) {
                                                    "TER detectado en $detectedCount/${missing.size} fondo(s) vía Financial Times."
                                                } else {
                                                    "No se encontró TER automático; puedes escribirlo manualmente."
                                                }
                                            } else {
                                                notice = "No se encontró TER automático; puedes escribirlo manualmente."
                                            }
                                            terBusy = false
                                        }
                                    },
                                ) {
                                    Text(if (terBusy) "Buscando…" else "Detectar TER", color = OledColors.TextPrimary, fontSize = 12.sp)
                                }
                            }
                        }
                        if (abs(weightSumPct - 100.0) > 0.15 && activePf.funds.isNotEmpty()) {
                            OutlinedButton(onClick = {
                                normalizeSeq++
                                updateActivePf { p -> p.copy(funds = PortfolioAnalytics.sortHoldingsByWeight(PortfolioAnalytics.normalizeWeights(p.funds))) }
                            }) {
                                Text("Normalizar 100%", color = OledColors.TextPrimary, fontSize = 12.sp)
                            }
                        }
                    }
                }

                "appearance" -> {
                    CardBox {
                        Text("Vista inicial", color = OledColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("percent" to "%", "eur" to "€").forEach { (m, label) ->
                                val selected = draft.display.defaultMode == m
                                OutlinedButton(
                                    onClick = { draft = draft.copy(display = draft.display.copy(defaultMode = m)) },
                                    colors = ButtonDefaults.outlinedButtonColors(
                                        containerColor = if (selected) Color(0x28FFFFFF) else Color.Transparent,
                                    ),
                                ) {
                                    Text(label, color = OledColors.TextPrimary)
                                }
                            }
                        }
                    }
                    CardBox {
                        Text("Periodo inicial", color = OledColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            TIME_RANGES.forEach { r ->
                                val selected = draft.display.defaultRange == r
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (selected) Color(0x28FFFFFF) else OledColors.SurfaceHigh)
                                        .clickable { draft = draft.copy(display = draft.display.copy(defaultRange = r)) }
                                        .padding(vertical = 8.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        r,
                                        color = if (selected) OledColors.TextPrimary else OledColors.TextSecondary,
                                        fontSize = 10.5.sp,
                                        maxLines = 1,
                                    )
                                }
                            }
                        }
                    }
                    CardBox {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Opacidad OLED del widget", color = OledColors.TextPrimary, fontSize = 14.sp)
                            Text("${(draft.display.backgroundOpacity * 100).toInt()}%", color = OledColors.TextSecondary, fontSize = 13.sp)
                        }
                        Slider(
                            value = draft.display.backgroundOpacity.toFloat(),
                            onValueChange = { draft = draft.copy(display = draft.display.copy(backgroundOpacity = it.toDouble())) },
                            valueRange = 0.65f..1f,
                            colors = SliderDefaults.colors(thumbColor = Color.White, activeTrackColor = OledColors.Green),
                        )
                    }
                }

                "drive" -> {
                    CardBox {
                        Text("Google Drive privado (appDataFolder)", color = OledColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(4.dp))
                        Text(
                            "Cada familiar inicia sesión con su propia cuenta de Google. Los datos viven en un espacio oculto y aislado.",
                            color = OledColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                        Spacer(Modifier.height(8.dp))
                        Text(
                            if (state.drive.connected) "Conectado${state.drive.email?.let { " · $it" }.orEmpty()}" else "Solo local (offline-first)",
                            color = if (state.drive.connected) OledColors.Green else OledColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                        state.drive.lastSyncedAt?.let {
                            Text("Última sync: ${Formatters.formatFullDateES(it)}", color = OledColors.TextTertiary, fontSize = 11.sp)
                        }
                        state.drive.message?.let { Text(it, color = OledColors.Green, fontSize = 11.5.sp) }
                        state.drive.error?.let { Text(it, color = OledColors.Red, fontSize = 11.5.sp) }
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { onStartDriveSync("auto") },
                                enabled = !state.drive.busy,
                                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black),
                            ) {
                                Text(if (state.drive.connected) "Sincronizar" else "Conectar con Google", fontSize = 12.sp)
                            }
                            if (state.drive.connected) {
                                OutlinedButton(onClick = onDisconnectDrive, enabled = !state.drive.busy) {
                                    Text("Desconectar", color = OledColors.TextPrimary, fontSize = 12.sp)
                                }
                            }
                        }
                    }

                    CardBox {
                        Text("Copia local (sin nube)", color = OledColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(4.dp))
                        Text("Exporta o importa tus carteras como portfolio.json entre Windows y Android.", color = OledColors.TextSecondary, fontSize = 12.sp)
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { exportLauncher.launch("vanguard-portfolio-${LocalDate.now()}.json") }) {
                                Text("Exportar JSON", color = OledColors.TextPrimary, fontSize = 12.sp)
                            }
                            OutlinedButton(onClick = { importLauncher.launch(arrayOf("application/json", "*/*")) }) {
                                Text("Importar JSON", color = OledColors.TextPrimary, fontSize = 12.sp)
                            }
                        }
                    }
                }

                "updates" -> {
                    CardBox {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Vanguard Portfolio Widget", color = OledColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(if (state.update.status == "available") OledColors.GreenBg else OledColors.SurfaceHigh)
                                    .padding(horizontal = 8.dp, vertical = 2.dp),
                            ) {
                                Text("v$appVersion", color = if (state.update.status == "available") OledColors.Green else OledColors.TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        when (state.update.status) {
                            "checking" -> Text("Buscando última versión Android en GitHub Releases…", color = OledColors.TextSecondary, fontSize = 12.sp)
                            "up-to-date" -> Text("Tienes instalada la última versión (v$appVersion).", color = OledColors.Green, fontSize = 12.sp)
                            "available" -> Text("Nueva versión disponible: v${state.update.info?.latestVersion}", color = OledColors.Green, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                            "error" -> Text(state.update.error ?: "Error comprobando actualizaciones.", color = OledColors.Red, fontSize = 12.sp)
                            else -> Text("Comprueba si hay un nuevo APK firmado en GitHub Releases.", color = OledColors.TextSecondary, fontSize = 12.sp)
                        }
                        Spacer(Modifier.height(10.dp))
                        if (state.update.status == "available") {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Button(
                                    onClick = onOpenUpdate,
                                    colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black),
                                ) {
                                    Text("Descargar APK v${state.update.info?.latestVersion}", fontSize = 12.sp)
                                }
                                Text(
                                    "La descarga se abre en el navegador del sistema (sin permiso REQUEST_INSTALL_PACKAGES).",
                                    color = OledColors.TextTertiary,
                                    fontSize = 11.sp,
                                )
                            }
                        } else {
                            Button(
                                onClick = onCheckUpdate,
                                enabled = state.update.status != "checking",
                                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black),
                            ) {
                                Text("Buscar actualizaciones", fontSize = 12.sp)
                            }
                        }
                    }
                }
            }

            notice?.let {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(OledColors.GreenBg)
                        .padding(10.dp),
                ) {
                    Text(it, color = OledColors.Green, fontSize = 12.sp)
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }

    if (newPfDialogOpen) {
        var name by remember { mutableStateOf("") }
        var templateVanguard by remember { mutableStateOf(true) }
        AlertDialog(
            onDismissRequest = { newPfDialogOpen = false },
            containerColor = OledColors.Surface,
            title = { Text("Nueva cartera", color = OledColors.TextPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Nombre") },
                        singleLine = true,
                        colors = oledFieldColors(),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { templateVanguard = true },
                            colors = ButtonDefaults.outlinedButtonColors(containerColor = if (templateVanguard) Color(0x28FFFFFF) else Color.Transparent),
                        ) { Text("5 Vanguard", color = OledColors.TextPrimary, fontSize = 11.sp) }
                        OutlinedButton(
                            onClick = { templateVanguard = false },
                            colors = ButtonDefaults.outlinedButtonColors(containerColor = if (!templateVanguard) Color(0x28FFFFFF) else Color.Transparent),
                        ) { Text("Vacía", color = OledColors.TextPrimary, fontSize = 11.sp) }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val created = createPortfolioEntry(name.ifBlank { "Cartera ${draft.portfolios.size + 1}" }, templateVanguard)
                    draft = draft.copy(activePortfolioId = created.id, portfolios = draft.portfolios + created)
                    editingPfId = created.id
                    newPfDialogOpen = false
                    if (!templateVanguard) searchDialogOpen = true
                }) { Text("Crear", color = OledColors.Green) }
            },
            dismissButton = { TextButton(onClick = { newPfDialogOpen = false }) { Text("Cancelar", color = OledColors.TextSecondary) } },
        )
    }

    if (searchDialogOpen) {
        AssetSearchDialog(
            onSearch = onSearchAssets,
            onResolve = onResolveAssetQuote,
            onAdd = { meta, hit, query ->
                if (activePf.funds.any { it.symbol.equals(meta.symbol, ignoreCase = true) }) {
                    notice = "${meta.symbol} ya está en esta cartera."
                } else {
                    val qUp = query.trim().uppercase()
                    val isinMatch = if (Regex("^[A-Z]{2}[A-Z0-9]{9}[0-9]$").matches(qUp)) qUp else null
                    val resolvedIsin = isinMatch ?: meta.isin
                    val holding = AssetHoldingConfig(
                        id = resolvedIsin ?: meta.symbol,
                        symbol = meta.symbol,
                        isin = resolvedIsin,
                        ftSymbol = meta.ftSymbol ?: resolvedIsin?.let { "$it:EUR" },
                        name = meta.name,
                        shortName = meta.shortName.ifBlank { hit.shortName.ifBlank { meta.symbol } }.take(28),
                        category = if (hit.quoteType == "MUTUALFUND") "Fondo" else hit.quoteType,
                        currency = meta.currency,
                        ocf = meta.ocf,
                        targetWeight = if (activePf.funds.isEmpty()) 1.0 else 0.0,
                        shares = 0.0,
                    )
                    if (meta.latestPriceEur > 0.0) {
                        localNavs = localNavs + (holding.id to meta.latestPriceEur) + (holding.symbol to meta.latestPriceEur)
                    }
                    updateActivePf { p -> p.copy(funds = PortfolioAnalytics.sortHoldingsByWeight(p.funds + holding)) }
                    val terNote = meta.ocf?.let { " · TER ${Formatters.formatPercentES(it * 100.0, decimals = 2, withSign = false)}" }.orEmpty()
                    notice = "Añadido ${holding.shortName} (${meta.currency}${if (!meta.currency.equals("EUR", true)) " → EUR" else ""})$terNote."
                }
                searchDialogOpen = false
            },
            onDismiss = { searchDialogOpen = false },
        )
    }
}

@Composable
private fun AssetSearchDialog(
    onSearch: suspend (String) -> List<YahooSearchHit>,
    onResolve: suspend (String) -> AssetQuoteMeta,
    onAdd: (AssetQuoteMeta, YahooSearchHit, String) -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<YahooSearchHit>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = OledColors.Surface,
        title = { Text("Buscar en Yahoo Finance", color = OledColors.TextPrimary, fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = { Text("ISIN, VWCE, AAPL...") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                        colors = oledFieldColors(),
                    )
                    Button(
                        onClick = {
                            if (query.trim().length < 2) return@Button
                            busy = true
                            err = null
                            scope.launch {
                                runCatching { onSearch(query.trim()) }
                                    .onSuccess { results = it }
                                    .onFailure { err = it.message }
                                busy = false
                            }
                        },
                        enabled = !busy,
                        colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black),
                    ) { Text(if (busy) "…" else "Ir") }
                }
                err?.let { Text(it, color = OledColors.Red, fontSize = 11.sp) }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(220.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    results.forEach { hit ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(OledColors.SurfaceHigh)
                                .clickable(enabled = !busy) {
                                    busy = true
                                    scope.launch {
                                        runCatching { onResolve(hit.symbol) }
                                            .onSuccess { meta -> onAdd(meta, hit, query) }
                                            .onFailure { err = it.message }
                                        busy = false
                                    }
                                }
                                .padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(hit.name, color = OledColors.TextPrimary, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${hit.symbol} · ${hit.quoteType} · ${hit.exchange}", color = OledColors.TextTertiary, fontSize = 10.sp)
                            }
                            Text("Añadir", color = OledColors.Green, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cerrar", color = OledColors.TextSecondary) } },
    )
}

@Composable
private fun CardBox(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(OledColors.Surface)
            .border(0.5.dp, OledColors.Hairline, RoundedCornerShape(14.dp))
            .padding(14.dp),
    ) {
        content()
    }
}

@Composable
internal fun oledFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = OledColors.TextPrimary,
    unfocusedTextColor = OledColors.TextPrimary,
    focusedBorderColor = Color(0x55FFFFFF),
    unfocusedBorderColor = OledColors.Hairline,
    focusedLabelColor = OledColors.TextSecondary,
    unfocusedLabelColor = OledColors.TextTertiary,
    cursorColor = OledColors.Green,
)

private fun formatNum(value: Double, decimals: Int): String =
    if (value == 0.0) "" else String.format(Locale.US, "%.${decimals}f", value).trimEnd('0').trimEnd('.')

@Composable
private fun DecimalInputField(
    value: Double,
    decimals: Int,
    syncKey: Any,
    label: String,
    placeholder: String? = null,
    modifier: Modifier = Modifier,
    onValueChange: (Double) -> Unit,
) {
    var text by remember(syncKey) { mutableStateOf(formatNum(value, decimals)) }
    OutlinedTextField(
        value = text,
        onValueChange = { raw ->
            val filtered = raw.filter { it.isDigit() || it == '.' || it == ',' }
            text = filtered
            val parsed = filtered.replace(",", ".").toDoubleOrNull()?.coerceAtLeast(0.0) ?: 0.0
            onValueChange(parsed)
        },
        label = { Text(label, fontSize = 10.sp) },
        placeholder = if (placeholder != null) ({ Text(placeholder) }) else null,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        singleLine = true,
        modifier = modifier,
        colors = oledFieldColors(),
    )
}

private fun formatOptionalNum(value: Double?, decimals: Int): String =
    when {
        value == null -> ""
        value == 0.0 -> "0"
        else -> String.format(Locale.US, "%.${decimals}f", value).trimEnd('0').trimEnd('.')
    }

@Composable
private fun OptionalDecimalInputField(
    value: Double?,
    decimals: Int,
    syncKey: Any,
    label: String,
    placeholder: String? = null,
    modifier: Modifier = Modifier,
    onValueChange: (Double?) -> Unit,
) {
    var text by remember(syncKey) { mutableStateOf(formatOptionalNum(value, decimals)) }
    OutlinedTextField(
        value = text,
        onValueChange = { raw ->
            val filtered = raw.filter { it.isDigit() || it == '.' || it == ',' }
            text = filtered
            if (filtered.isBlank()) {
                onValueChange(null)
            } else {
                val parsed = filtered.replace(",", ".").toDoubleOrNull()?.coerceAtLeast(0.0)
                if (parsed != null) onValueChange(parsed)
            }
        },
        label = { Text(label, fontSize = 10.sp) },
        placeholder = if (placeholder != null) ({ Text(placeholder) }) else null,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        singleLine = true,
        modifier = modifier,
        colors = oledFieldColors(),
    )
}

