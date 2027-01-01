package com.vanguard.portfoliowidget.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.appwidget.GlanceAppWidgetManager
import com.vanguard.portfoliowidget.data.PortfolioRepository
import com.vanguard.portfoliowidget.data.WidgetBinding
import com.vanguard.portfoliowidget.domain.ALL_PORTFOLIOS_ID
import com.vanguard.portfoliowidget.domain.PortfolioConfigV2
import kotlinx.coroutines.launch

class WidgetConfigActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val appWidgetId = intent?.extras?.getInt(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID,
        ) ?: AppWidgetManager.INVALID_APPWIDGET_ID

        setResult(RESULT_CANCELED)
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }

        val repo = PortfolioRepository(this)
        setContent {
            var config by remember { mutableStateOf<PortfolioConfigV2?>(null) }
            val scope = rememberCoroutineScope()

            LaunchedEffect(Unit) {
                config = repo.loadConfig()
            }

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black)
                    .padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Spacer(Modifier.height(24.dp))
                Text(
                    text = "Elige qué cartera mostrar",
                    color = Color.White,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "Cada widget puede fijarse a una cartera distinta.",
                    color = Color(0xFF98989D),
                    fontSize = 13.sp,
                )
                Spacer(Modifier.height(8.dp))

                val cfg = config
                if (cfg != null) {
                    val options = cfg.portfolios.map { it.id to it.name } +
                        if (cfg.portfolios.size > 1) listOf(ALL_PORTFOLIOS_ID to "Todas las carteras") else emptyList()

                    options.forEach { (id, name) ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(Color(0xFF141416))
                                .clickable {
                                    scope.launch {
                                        val binding = WidgetBinding(
                                            portfolioId = id,
                                            range = cfg.display.defaultRange,
                                            mode = cfg.display.defaultMode,
                                        )
                                        repo.saveWidgetBinding(appWidgetId, binding)
                                        val mgr = GlanceAppWidgetManager(this@WidgetConfigActivity)
                                        runCatching {
                                            val gId = mgr.getGlanceIdBy(appWidgetId)
                                            WidgetUpdater.pushWidgetBinding(
                                                context = this@WidgetConfigActivity,
                                                appWidgetId = appWidgetId,
                                                glanceId = gId,
                                                binding = binding,
                                                bumpDataRev = true,
                                            )
                                        }
                                        RefreshWorker.schedule(this@WidgetConfigActivity)
                                        val resultValue = Intent().putExtra(
                                            AppWidgetManager.EXTRA_APPWIDGET_ID,
                                            appWidgetId,
                                        )
                                        setResult(RESULT_OK, resultValue)
                                        finish()
                                    }
                                }
                                .padding(16.dp),
                        ) {
                            Text(
                                text = name,
                                color = Color.White,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }
            }
        }
    }
}
