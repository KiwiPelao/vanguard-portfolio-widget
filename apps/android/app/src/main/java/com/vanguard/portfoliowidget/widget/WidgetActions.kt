package com.vanguard.portfoliowidget.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import androidx.glance.GlanceId
import androidx.glance.action.ActionParameters
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.state.updateAppWidgetState
import com.vanguard.portfoliowidget.data.PortfolioRepository

val PARAM_RANGE_KEY = ActionParameters.Key<String>("range_key")

class TogglePrivacyAction : ActionCallback {
    override suspend fun onAction(
        context: Context,
        glanceId: GlanceId,
        parameters: ActionParameters,
    ) {
        val repo = PortfolioRepository(context)
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(glanceId)
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
        val fallback = repo.getWidgetBinding(appWidgetId)
        var nextMode = if (fallback.mode == "eur") "percent" else "eur"
        var resolvedPf = fallback.portfolioId
        var resolvedRange = fallback.range

        updateAppWidgetState(context, glanceId) { prefs ->
            val currentMode = prefs[WIDGET_MODE_KEY] ?: fallback.mode
            nextMode = if (currentMode == "eur") "percent" else "eur"
            resolvedPf = prefs[WIDGET_PORTFOLIO_ID_KEY] ?: fallback.portfolioId
            resolvedRange = prefs[WIDGET_RANGE_KEY] ?: fallback.range
            prefs[WIDGET_PORTFOLIO_ID_KEY] = resolvedPf
            prefs[WIDGET_RANGE_KEY] = resolvedRange
            prefs[WIDGET_MODE_KEY] = nextMode
            prefs[WIDGET_ACTION_SEQ_KEY] = (prefs[WIDGET_ACTION_SEQ_KEY] ?: 0L) + 1L
        }
        repo.saveWidgetBinding(
            appWidgetId,
            fallback.copy(portfolioId = resolvedPf, range = resolvedRange, mode = nextMode),
        )
        PortfolioGlanceWidget().update(context, glanceId)
    }
}

class SelectRangeAction : ActionCallback {
    override suspend fun onAction(
        context: Context,
        glanceId: GlanceId,
        parameters: ActionParameters,
    ) {
        val nextRange = parameters[PARAM_RANGE_KEY] ?: return
        val repo = PortfolioRepository(context)
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(glanceId)
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
        val fallback = repo.getWidgetBinding(appWidgetId)
        var resolvedPf = fallback.portfolioId
        var resolvedMode = fallback.mode

        updateAppWidgetState(context, glanceId) { prefs ->
            resolvedPf = prefs[WIDGET_PORTFOLIO_ID_KEY] ?: fallback.portfolioId
            resolvedMode = prefs[WIDGET_MODE_KEY] ?: fallback.mode
            prefs[WIDGET_PORTFOLIO_ID_KEY] = resolvedPf
            prefs[WIDGET_RANGE_KEY] = nextRange
            prefs[WIDGET_MODE_KEY] = resolvedMode
            prefs[WIDGET_ACTION_SEQ_KEY] = (prefs[WIDGET_ACTION_SEQ_KEY] ?: 0L) + 1L
        }
        repo.saveWidgetBinding(
            appWidgetId,
            fallback.copy(portfolioId = resolvedPf, range = nextRange, mode = resolvedMode),
        )
        PortfolioGlanceWidget().update(context, glanceId)
    }
}

class RefreshWidgetAction : ActionCallback {
    override suspend fun onAction(
        context: Context,
        glanceId: GlanceId,
        parameters: ActionParameters,
    ) {
        val repo = PortfolioRepository(context)
        runCatching { repo.fetchNavHistory(forceRefresh = true) }
        repo.refreshAllWidgets()
    }
}
