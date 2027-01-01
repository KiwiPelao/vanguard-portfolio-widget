package com.vanguard.portfoliowidget.ui

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.vanguard.portfoliowidget.widget.PortfolioGlanceWidget
import com.vanguard.portfoliowidget.widget.RefreshWorker

class MainActivity : ComponentActivity() {

    private val viewModel: PortfolioViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.BLACK),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.BLACK),
        )
        super.onCreate(savedInstanceState)
        RefreshWorker.schedule(this)
        handleWidgetIntent(intent)

        setContent {
            VanguardOledTheme {
                val state by viewModel.state.collectAsState()
                var showSettings by remember { mutableStateOf(false) }
                val snackHost = remember { SnackbarHostState() }

                LaunchedEffect(state.toast) {
                    val msg = state.toast ?: return@LaunchedEffect
                    snackHost.showSnackbar(msg)
                    viewModel.clearToast()
                }

                Scaffold(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(OledColors.Black)
                        .safeDrawingPadding(),
                    containerColor = OledColors.Black,
                    snackbarHost = {
                        SnackbarHost(snackHost) { data ->
                            Snackbar(
                                snackbarData = data,
                                containerColor = OledColors.SurfaceHigh,
                                contentColor = Color.White,
                            )
                        }
                    },
                ) { innerPadding ->
                    Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                        if (showSettings) {
                            SettingsScreen(
                                state = state,
                                appVersion = viewModel.appVersion,
                                initialNavs = viewModel.latestNavMap(),
                                onSearchAssets = viewModel::searchAssets,
                                onResolveAssetQuote = viewModel::resolveAssetQuote,
                                onLookupAssetTer = viewModel::lookupAssetTer,
                                onExportJson = viewModel::exportConfigJson,
                                onImportJson = viewModel::importConfigJson,
                                onSaveConfig = viewModel::saveConfig,
                                onStartDriveSync = viewModel::startDriveSync,
                                onDriveResolutionResult = viewModel::onDriveResolutionResult,
                                onConsumeDriveResolution = viewModel::consumeDriveResolution,
                                onDisconnectDrive = viewModel::disconnectDrive,
                                onCheckUpdate = { viewModel.checkForUpdates(silent = false) },
                                onOpenUpdate = viewModel::openUpdateInBrowser,
                                onBack = { showSettings = false },
                            )
                        } else {
                            PortfolioScreen(
                                state = state,
                                onSelectPortfolio = viewModel::selectPortfolio,
                                onSelectRange = viewModel::setRange,
                                onToggleMode = viewModel::toggleDisplayMode,
                                onRefresh = { viewModel.refreshMarketData(forceRefresh = true) },
                                onOpenSettings = { showSettings = true },
                                onSelectFund = viewModel::selectFund,
                                onClearFund = viewModel::clearFundSelection,
                                onFetchAssetHoldings = viewModel::fetchAssetHoldings,
                                onSaveCustomFactsheet = viewModel::saveCustomFactsheet,
                            )
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleWidgetIntent(intent)
    }

    private fun handleWidgetIntent(intent: Intent?) {
        val pfId = intent?.getStringExtra(PortfolioGlanceWidget.EXTRA_PORTFOLIO_ID)
        if (!pfId.isNullOrBlank()) {
            viewModel.selectPortfolio(pfId)
        }
    }
}
