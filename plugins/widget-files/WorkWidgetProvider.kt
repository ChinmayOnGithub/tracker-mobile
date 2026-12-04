package com.chinmaypatil.tracker.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import com.chinmaypatil.tracker.R
import org.json.JSONObject
import java.util.Locale

class WorkWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.tracker_work_widget)

            val prefs = context.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
            val snapshotJsonStr = prefs.getString("tracker_widget_snapshot", null)

            if (!snapshotJsonStr.isNullOrEmpty()) {
                try {
                    val snapshot = JSONObject(snapshotJsonStr)
                    val work = snapshot.optJSONObject("work")

                    if (work != null) {
                        val isActive = work.optBoolean("isActive", false)
                        val status = work.optString("status", if (isActive) "ACTIVE" else "IDLE")
                        val mode = work.optString("mode", "").uppercase(Locale.US)
                        val elapsedSeconds = work.optLong("elapsedSeconds", 0L).coerceAtLeast(0L)
                        val dailyTotalHours = work.optDouble("dailyTotalHours", elapsedSeconds / 3600.0)
                        val weeklyTotalHours = work.optDouble("weeklyTotalHours", 0.0)
                        val weeklyGoal = work.optDouble("weeklyGoal", 0.0)

                        val badgeText = when {
                            status == "ACTIVE" && mode.isNotEmpty() -> "LIVE • $mode"
                            status == "PAUSED" && mode.isNotEmpty() -> "PAUSED • $mode"
                            status == "COMPLETED" && mode.isNotEmpty() -> "DONE • $mode"
                            else -> "READY"
                        }
                        views.setTextViewText(R.id.work_widget_status_badge, badgeText)
                        views.setTextColor(
                            R.id.work_widget_status_badge,
                            when (status) {
                                "ACTIVE" -> Color.parseColor("#10b981")
                                "PAUSED" -> Color.parseColor("#f59e0b")
                                "COMPLETED" -> Color.parseColor("#38bdf8")
                                else -> Color.parseColor("#9ba3af")
                            }
                        )

                        if (status == "ACTIVE") {
                            val baseElapsedRealtime = SystemClock.elapsedRealtime() - (elapsedSeconds * 1000L)
                            views.setChronometer(R.id.work_widget_chronometer, baseElapsedRealtime, null, true)
                            views.setViewVisibility(R.id.work_widget_chronometer, View.VISIBLE)
                            views.setViewVisibility(R.id.work_widget_hours_text, View.GONE)
                            views.setTextViewText(
                                R.id.work_widget_subtitle,
                                String.format(Locale.US, "%.2fh logged today • Tap to manage", dailyTotalHours)
                            )
                        } else {
                            views.setChronometer(R.id.work_widget_chronometer, SystemClock.elapsedRealtime(), null, false)
                            views.setViewVisibility(R.id.work_widget_chronometer, View.GONE)
                            views.setViewVisibility(R.id.work_widget_hours_text, View.VISIBLE)
                            views.setTextViewText(
                                R.id.work_widget_hours_text,
                                String.format(Locale.US, "%.2fh today", dailyTotalHours)
                            )
                            views.setTextViewText(
                                R.id.work_widget_subtitle,
                                when (status) {
                                    "PAUSED" -> "Session paused • Tap to resume or finish"
                                    "COMPLETED" -> "Day completed • Tap for details"
                                    else -> "Tap to start timer or log hours"
                                }
                            )
                        }

                        val progressPercent = if (weeklyGoal > 0.0) {
                            ((weeklyTotalHours / weeklyGoal) * 100.0).toInt().coerceIn(0, 100)
                        } else {
                            0
                        }
                        views.setTextViewText(
                            R.id.work_widget_weekly_text,
                            if (weeklyGoal > 0.0) String.format(Locale.US, "%.2fh / %.2fh", weeklyTotalHours, weeklyGoal) else String.format(Locale.US, "%.2fh / —", weeklyTotalHours)
                        )
                        views.setProgressBar(R.id.work_widget_progress_bar, 100, progressPercent, false)
                    }
                } catch (_: Exception) {
                    views.setTextViewText(R.id.work_widget_status_badge, "TRACKER")
                    views.setTextViewText(R.id.work_widget_subtitle, "Tap to open Work Tracker")
                }
            }

            // Open Today so the timer card and analytics stay in the app's primary flow.
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("tracker:///")).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                1,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.work_widget_container, pendingIntent)

            val currentStatus = runCatching {
                JSONObject(snapshotJsonStr ?: "{}").optJSONObject("work")
                    ?.optString("status", "IDLE") ?: "IDLE"
            }.getOrDefault("IDLE")
            val action = when (currentStatus) {
                "ACTIVE" -> "finish"
                "PAUSED" -> "resume"
                else -> "start"
            }
            views.setTextViewText(
                R.id.work_widget_action_button,
                when (action) {
                    "finish" -> "STOP WORK"
                    "resume" -> "RESUME WORK"
                    else -> "START WORK"
                }
            )
            val actionIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("tracker:///?widgetAction=$action&widgetRequest=${System.currentTimeMillis()}")
            ).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val actionPendingIntent = PendingIntent.getActivity(
                context,
                1000 + appWidgetId,
                actionIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.work_widget_action_button, actionPendingIntent)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        fun notifyAllWidgets(context: Context) {
            val appWidgetManager = AppWidgetManager.getInstance(context)
            val thisWidget = ComponentName(context, WorkWidgetProvider::class.java)
            val appWidgetIds = appWidgetManager.getAppWidgetIds(thisWidget)
            for (appWidgetId in appWidgetIds) {
                updateAppWidget(context, appWidgetManager, appWidgetId)
            }
        }
    }
}
