package com.vanguard.portfoliowidget.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import androidx.glance.GlanceId
import androidx.glance.action.ActionParameters
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.action.ActionCallback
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
        val current = repo.getWidgetBinding(appWidgetId)
        val nextMode = if (current.mode == "eur") "percent" else "eur"
        repo.saveWidgetBinding(appWidgetId, current.copy(mode = nextMode))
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
        val current = repo.getWidgetBinding(appWidgetId)
        repo.saveWidgetBinding(appWidgetId, current.copy(range = nextRange))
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
        PortfolioGlanceWidget().update(context, glanceId)
    }
}
