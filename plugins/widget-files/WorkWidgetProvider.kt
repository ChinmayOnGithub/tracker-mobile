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
import java.text.SimpleDateFormat
import java.util.Date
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
        private fun localTodayStr(): String {
            return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        }

        private fun renderEmptyWorkState(views: RemoteViews, subtitle: String, badge: String) {
            views.setChronometer(R.id.work_widget_chronometer, SystemClock.elapsedRealtime(), null, false)
            views.setViewVisibility(R.id.work_widget_chronometer, View.GONE)
            views.setViewVisibility(R.id.work_widget_hours_text, View.VISIBLE)
            views.setTextViewText(R.id.work_widget_status_badge, badge)
            views.setTextColor(R.id.work_widget_status_badge, Color.parseColor("#9ba3af"))
            views.setTextViewText(R.id.work_widget_hours_text, "0.00h today")
            views.setTextViewText(R.id.work_widget_subtitle, subtitle)
            views.setTextViewText(R.id.work_widget_weekly_text, "0.00h / —")
            views.setProgressBar(R.id.work_widget_progress_bar, 100, 0, false)
        }

        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.tracker_work_widget)

            val prefs = context.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
            val snapshotJsonStr = prefs.getString("tracker_widget_snapshot", null)
            var currentStatus = "IDLE"

            if (!snapshotJsonStr.isNullOrEmpty()) {
                try {
                    val snapshot = JSONObject(snapshotJsonStr)
                    val snapshotDate = snapshot.optString("date", "")
                    val isStaleDay = snapshotDate.isNotEmpty() && snapshotDate != localTodayStr()
                    val generatedAtEpochMs = snapshot.optLong("generatedAtEpochMs", 0L)
                    val work = snapshot.optJSONObject("work")

                    if (work != null) {
                        val isActive = work.optBoolean("isActive", false)
                        val rawStatus = work.optString("status", if (isActive) "ACTIVE" else "IDLE")
                        // On a new calendar day, previous completed entries belong to yesterday unless an open timer is still active/paused
                        val status = if (isStaleDay && rawStatus != "ACTIVE" && rawStatus != "PAUSED") "IDLE" else rawStatus
                        currentStatus = status

                        val mode = work.optString("mode", "").uppercase(Locale.US)
                        val elapsedSeconds = work.optLong("elapsedSeconds", 0L).coerceAtLeast(0L)
                        val driftSeconds = if (status == "ACTIVE" && generatedAtEpochMs > 0L) {
                            ((System.currentTimeMillis() - generatedAtEpochMs) / 1000L).coerceAtLeast(0L)
                        } else {
                            0L
                        }
                        val liveElapsedSeconds = elapsedSeconds + driftSeconds
                        val baseDailyHours = if (isStaleDay && status == "IDLE") 0.0 else work.optDouble("dailyTotalHours", elapsedSeconds / 3600.0)
                        val liveDailyHours = if (status == "ACTIVE") baseDailyHours + (driftSeconds / 3600.0) else baseDailyHours
                        val baseWeeklyHours = work.optDouble("weeklyTotalHours", 0.0)
                        val liveWeeklyHours = if (status == "ACTIVE") baseWeeklyHours + (driftSeconds / 3600.0) else baseWeeklyHours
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
                            val baseElapsedRealtime = SystemClock.elapsedRealtime() - (liveElapsedSeconds * 1000L)
                            views.setChronometer(R.id.work_widget_chronometer, baseElapsedRealtime, null, true)
                            views.setViewVisibility(R.id.work_widget_chronometer, View.VISIBLE)
                            views.setViewVisibility(R.id.work_widget_hours_text, View.GONE)
                            views.setTextViewText(
                                R.id.work_widget_subtitle,
                                String.format(Locale.US, "%.2fh logged today • Tap to manage", liveDailyHours)
                            )
                        } else {
                            views.setChronometer(R.id.work_widget_chronometer, SystemClock.elapsedRealtime(), null, false)
                            views.setViewVisibility(R.id.work_widget_chronometer, View.GONE)
                            views.setViewVisibility(R.id.work_widget_hours_text, View.VISIBLE)
                            views.setTextViewText(
                                R.id.work_widget_hours_text,
                                String.format(Locale.US, "%.2fh today", liveDailyHours)
                            )
                            views.setTextViewText(
                                R.id.work_widget_subtitle,
                                when {
                                    status == "PAUSED" -> "Session paused • Tap to resume or finish"
                                    status == "COMPLETED" -> "Day completed • Tap for details"
                                    isStaleDay -> "New day • Tap to start work"
                                    else -> "Tap to start timer or log hours"
                                }
                            )
                        }

                        val progressPercent = if (weeklyGoal > 0.0) {
                            ((liveWeeklyHours / weeklyGoal) * 100.0).toInt().coerceIn(0, 100)
                        } else {
                            0
                        }
                        views.setTextViewText(
                            R.id.work_widget_weekly_text,
                            if (weeklyGoal > 0.0) String.format(Locale.US, "%.2fh / %.2fh", liveWeeklyHours, weeklyGoal) else String.format(Locale.US, "%.2fh / —", liveWeeklyHours)
                        )
                        views.setProgressBar(R.id.work_widget_progress_bar, 100, progressPercent, false)
                    } else {
                        renderEmptyWorkState(views, "Tap to start timer or log hours", "READY")
                    }
                } catch (_: Exception) {
                    renderEmptyWorkState(views, "Tap to open Work Tracker", "TRACKER")
                }
            } else {
                renderEmptyWorkState(views, "Open Tracker to sync work data", "SYNC NEEDED")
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
