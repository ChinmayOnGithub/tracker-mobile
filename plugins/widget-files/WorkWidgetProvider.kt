package com.chinmaypatil.tracker.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.chinmaypatil.tracker.R
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.net.URLEncoder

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

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        updateAppWidget(context, appWidgetManager, appWidgetId)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action != ACTION_WORK_ACTION) return

        val action = intent.getStringExtra(EXTRA_ACTION) ?: return
        val sessionIdExtra = intent.getStringExtra(EXTRA_SESSION_ID)
        val sessionVersionExtra = intent.getLongExtra(EXTRA_SESSION_VERSION, -1L).takeIf { it > 0L }
        val actionAtEpochMs = System.currentTimeMillis()
        val timeZoneId = TimeZone.getDefault().id
        val pendingResult = goAsync()

        Thread {
            try {
                handleWorkActionInBackground(context, action, sessionIdExtra, sessionVersionExtra, actionAtEpochMs, timeZoneId)
            } finally {
                pendingResult.finish()
            }
        }.start()
    }

    companion object {
        const val ACTION_WORK_ACTION = "com.chinmaypatil.tracker.widget.WORK_ACTION"
        const val EXTRA_ACTION = "work_action"
        const val EXTRA_SESSION_ID = "session_id"
        const val EXTRA_SESSION_VERSION = "session_version"

        private fun localTodayStr(): String {
            return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        }

        private fun dpToPx(context: Context, dp: Int): Int {
            return TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                dp.toFloat(),
                context.resources.displayMetrics
            ).toInt()
        }

        private fun openAppFallback(context: Context) {
            val launchIntent = Intent(Intent.ACTION_VIEW, Uri.parse("tracker:///")).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            context.startActivity(launchIntent)
        }

        private fun httpRequest(
            urlStr: String,
            method: String,
            token: String,
            bodyJson: String? = null
        ): Pair<Int, String> {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 10000
                readTimeout = 10000
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Accept", "application/json")
                if (bodyJson != null) {
                    setRequestProperty("Content-Type", "application/json")
                    doOutput = true
                }
            }
            try {
                if (bodyJson != null) {
                    OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                        writer.write(bodyJson)
                        writer.flush()
                    }
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val respText = if (stream != null) {
                    BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
                } else {
                    ""
                }
                return Pair(code, respText)
            } finally {
                conn.disconnect()
            }
        }

        private fun handleWorkActionInBackground(
            context: Context,
            action: String,
            sessionIdExtra: String?,
            sessionVersionExtra: Long?,
            actionAtEpochMs: Long,
            timeZoneId: String
        ) {
            val authPrefs = context.getSharedPreferences("TrackerWidgetAuth", Context.MODE_PRIVATE)
            val apiUrl = authPrefs.getString("api_url", null)?.trimEnd('/')
            val token = authPrefs.getString("auth_token", null)

            if (apiUrl.isNullOrEmpty() || token.isNullOrEmpty()) {
                openAppFallback(context)
                return
            }

            val today = localTodayStr()
            val endpoint = "$apiUrl/api/mobile/v1/work/session"

            try {
                var targetSessionId = sessionIdExtra
                var expectedVersion = sessionVersionExtra

                if (action != "start" && (targetSessionId.isNullOrEmpty() || expectedVersion == null)) {
                    val tz = URLEncoder.encode(timeZoneId, "UTF-8")
                    val (getCode, getBody) = httpRequest("$endpoint?date=$today&timeZone=$tz", "GET", token)
                    if (getCode in 200..299) {
                        val getJson = JSONObject(getBody).optJSONObject("data")
                        val activeObj = getJson?.optJSONObject("activeSession") ?: getJson?.optJSONObject("sessionForDate")
                        targetSessionId = activeObj?.optString("id", "")
                        expectedVersion = activeObj?.optLong("version", -1L)?.takeIf { it > 0L }
                    }
                }

                val mutationResult = when (action) {
                    "start" -> {
                        val payload = JSONObject().apply {
                            put("id", UUID.randomUUID().toString())
                            put("action", "start")
                            put("date", today)
                            put("mode", "office")
                            put("timeZone", timeZoneId)
                        }.toString()
                        httpRequest(endpoint, "POST", token, payload)
                    }
                    "pause", "resume", "finish" -> {
                        if (targetSessionId.isNullOrEmpty() || expectedVersion == null) {
                            openAppFallback(context)
                            return
                        }
                        val payload = JSONObject().apply {
                            put("id", targetSessionId)
                            put("action", action)
                            put("expectedVersion", expectedVersion)
                            put("timeZone", timeZoneId)
                            if (action == "finish") {
                                val finishedAt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                                    timeZone = TimeZone.getTimeZone("UTC")
                                }.format(Date(actionAtEpochMs))
                                put("finishedAt", finishedAt)
                            }
                        }.toString()
                        httpRequest(endpoint, "PATCH", token, payload)
                    }
                    else -> {
                        openAppFallback(context)
                        return
                    }
                }

                if (mutationResult.first !in 200..299) {
                    // e.g., session already active on another date or auth expired -> open app so user sees link/login
                    openAppFallback(context)
                    return
                }

                val tz = URLEncoder.encode(timeZoneId, "UTF-8")
                val (refreshCode, refreshBody) = httpRequest("$endpoint?date=$today&timeZone=$tz&_t=${System.currentTimeMillis()}", "GET", token)
                if (refreshCode in 200..299) {
                    val data = JSONObject(refreshBody).optJSONObject("data")
                    if (data != null) {
                        val prefs = context.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
                        val existingStr = prefs.getString("tracker_widget_snapshot", null)
                        val snapshot = if (!existingStr.isNullOrEmpty()) {
                            runCatching { JSONObject(existingStr) }.getOrElse { JSONObject() }
                        } else {
                            JSONObject()
                        }

                        val activeSession = data.optJSONObject("activeSession")
                        val sessionForDate = data.optJSONObject("sessionForDate")
                        val primary = activeSession ?: sessionForDate

                        val sessionsForDate = data.optJSONArray("sessionsForDate")
                        var totalDaySec = 0L
                        if (sessionsForDate != null) {
                            for (i in 0 until sessionsForDate.length()) {
                                val s = sessionsForDate.optJSONObject(i) ?: continue
                                totalDaySec += s.optLong("elapsedSeconds", s.optLong("durationSeconds", 0L))
                            }
                        } else if (sessionForDate != null) {
                            totalDaySec = sessionForDate.optLong("elapsedSeconds", sessionForDate.optLong("durationSeconds", 0L))
                        }

                        val primaryStatus = primary?.optString("status", "IDLE") ?: "IDLE"
                        val primaryElapsed = primary?.optLong("elapsedSeconds", primary.optLong("durationSeconds", 0L)) ?: 0L

                        val sid = primary?.optString("id", "") ?: ""
                        val workJson = JSONObject().apply {
                            put("sessionId", if (sid.isNotEmpty()) sid else JSONObject.NULL)
                            put("sessionVersion", primary?.optLong("version", -1L)?.takeIf { it > 0L } ?: JSONObject.NULL)
                            put("isActive", primaryStatus == "ACTIVE")
                            put("status", primaryStatus)
                            put("mode", primary?.optString("mode", "") ?: "")
                            put("elapsedSeconds", primaryElapsed)
                            put("dailyTotalHours", totalDaySec / 3600.0)
                            put("weeklyOfficeHours", data.optDouble("weeklyOfficeHours", 0.0))
                            put("weeklyTotalHours", data.optDouble("weeklyTotalHours", 0.0))
                            put("weeklyGoal", data.optDouble("weeklyGoal", 40.0))
                            put("activityName", "Work Tracker")
                        }

                        snapshot.put("version", 1)
                        snapshot.put("date", today)
                        snapshot.put("generatedAtEpochMs", System.currentTimeMillis())
                        snapshot.put("work", workJson)
                        if (!snapshot.has("today")) {
                            snapshot.put("today", JSONObject().apply {
                                put("completedCount", 0)
                                put("totalCount", 0)
                                put("progressPercent", 0)
                            })
                        }

                        prefs.edit().putString("tracker_widget_snapshot", snapshot.toString()).commit()
                        notifyAllWidgets(context)
                    }
                }
            } catch (_: Exception) {
                openAppFallback(context)
            }
        }

        private fun renderEmptyWorkState(
            views: RemoteViews,
            subtitle: String,
            badge: String,
            isCompactW: Boolean
        ) {
            views.setChronometer(R.id.work_widget_chronometer, SystemClock.elapsedRealtime(), null, false)
            views.setViewVisibility(R.id.work_widget_chronometer, View.GONE)
            views.setViewVisibility(R.id.work_widget_hours_text, View.VISIBLE)
            views.setTextViewText(R.id.work_widget_status_badge, badge)
            views.setTextColor(R.id.work_widget_status_badge, Color.parseColor("#9ba3af"))
            views.setTextViewText(R.id.work_widget_hours_text, if (isCompactW) "0.00h" else "0.00h today")
            views.setTextViewText(R.id.work_widget_subtitle, subtitle)
            views.setTextViewText(R.id.work_widget_weekly_text, "0.00h / —")
            views.setProgressBar(R.id.work_widget_progress_bar, 100, 0, false)
        }

        private fun buildWorkActionPendingIntent(
            context: Context,
            appWidgetId: Int,
            requestOffset: Int,
            action: String,
            sessionId: String?,
            sessionVersion: Long?
        ): PendingIntent {
            val intent = Intent(context, WorkWidgetProvider::class.java).apply {
                this.action = ACTION_WORK_ACTION
                putExtra(EXTRA_ACTION, action)
                if (!sessionId.isNullOrEmpty()) {
                    putExtra(EXTRA_SESSION_ID, sessionId)
                }
                if (sessionVersion != null && sessionVersion > 0L) {
                    putExtra(EXTRA_SESSION_VERSION, sessionVersion)
                }
            }
            return PendingIntent.getBroadcast(
                context,
                (appWidgetId * 10) + requestOffset,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.tracker_work_widget)
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            val minWidthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 220)
            val minHeightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 160)

            val isCompactH = minHeightDp < 135
            val isVeryCompactH = minHeightDp < 105
            val isCompactW = minWidthDp < 180
            val isTall = minHeightDp >= 200

            // Dynamic responsive spacing & font sizing to fit any widget size cleanly
            val outerPad = dpToPx(context, if (isCompactH) 8 else if (isTall) 14 else 11)
            val cardPad = dpToPx(context, if (isCompactH) 5 else if (isTall) 10 else 8)
            val btnHeight = dpToPx(context, if (isCompactH) 28 else 34)
            views.setViewPadding(R.id.work_widget_container, outerPad, outerPad, outerPad, outerPad)
            views.setViewPadding(R.id.work_widget_timer_card, cardPad, cardPad, cardPad, cardPad)

            views.setTextViewTextSize(R.id.work_widget_title, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 11f else if (isTall) 14f else 13f)
            views.setTextViewText(R.id.work_widget_title, if (isCompactW) "Work" else "Work Hours")
            views.setTextViewTextSize(R.id.work_widget_status_badge, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 9f else 10f)
            views.setTextViewTextSize(R.id.work_widget_chronometer, TypedValue.COMPLEX_UNIT_SP, if (isCompactH) 16f else if (isTall) 24f else 20f)
            views.setTextViewTextSize(R.id.work_widget_hours_text, TypedValue.COMPLEX_UNIT_SP, if (isCompactH) 15f else if (isTall) 22f else 18f)
            views.setTextViewTextSize(R.id.work_widget_subtitle, TypedValue.COMPLEX_UNIT_SP, if (isTall) 12f else 10.5f)
            views.setTextViewTextSize(R.id.work_widget_action_button, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 10f else 11f)
            views.setTextViewTextSize(R.id.work_widget_finish_button, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 10f else 11f)
            views.setInt(R.id.work_widget_action_button, "setHeight", btnHeight)
            views.setInt(R.id.work_widget_finish_button, "setHeight", btnHeight)

            views.setViewVisibility(R.id.work_widget_subtitle, if (minHeightDp < 155) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.work_widget_weekly_row, if (isVeryCompactH) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.work_widget_progress_bar, if (minHeightDp < 95) View.GONE else View.VISIBLE)

            val prefs = context.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
            val snapshotJsonStr = prefs.getString("tracker_widget_snapshot", null)
            var currentStatus = "IDLE"
            var activeSessionId: String? = null
            var activeSessionVersion: Long? = null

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
                        val status = if (isStaleDay && rawStatus != "ACTIVE" && rawStatus != "PAUSED") "IDLE" else rawStatus
                        currentStatus = status
                        activeSessionId = work.optString("sessionId", "").ifEmpty { null }
                        activeSessionVersion = work.optLong("sessionVersion", -1L).takeIf { it > 0L }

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
                            status == "ACTIVE" && mode.isNotEmpty() -> if (isCompactW) "LIVE" else "LIVE • $mode"
                            status == "PAUSED" && mode.isNotEmpty() -> if (isCompactW) "PAUSED" else "PAUSED • $mode"
                            status == "COMPLETED" && mode.isNotEmpty() -> if (isCompactW) "DONE" else "DONE • $mode"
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
                                String.format(Locale.US, "%.2fh logged today • Running", liveDailyHours)
                            )
                        } else {
                            views.setChronometer(R.id.work_widget_chronometer, SystemClock.elapsedRealtime(), null, false)
                            views.setViewVisibility(R.id.work_widget_chronometer, View.GONE)
                            views.setViewVisibility(R.id.work_widget_hours_text, View.VISIBLE)
                            views.setTextViewText(
                                R.id.work_widget_hours_text,
                                if (isCompactW) String.format(Locale.US, "%.2fh", liveDailyHours) else String.format(Locale.US, "%.2fh today", liveDailyHours)
                            )
                            views.setTextViewText(
                                R.id.work_widget_subtitle,
                                when {
                                    status == "PAUSED" -> "Paused • Tap Resume or Finish"
                                    status == "COMPLETED" -> "Day completed • Tap Start for another"
                                    isStaleDay -> "New day • Tap Start to track"
                                    else -> "Tap Start to track work"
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
                        renderEmptyWorkState(views, "Tap Start to track work", "READY", isCompactW)
                    }
                } catch (_: Exception) {
                    renderEmptyWorkState(views, "Tap to open Work Tracker", "TRACKER", isCompactW)
                }
            } else {
                renderEmptyWorkState(views, "Open Tracker to sync work data", if (isCompactW) "SYNC" else "SYNC NEEDED", isCompactW)
            }

            // Tapping the card container opens the app Today view
            val openAppIntent = Intent(Intent.ACTION_VIEW, Uri.parse("tracker:///")).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openPendingIntent = PendingIntent.getActivity(
                context,
                1,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.work_widget_container, openPendingIntent)

            // Action button executes directly in background via broadcast receiver (does not open app!)
            when (currentStatus) {
                "ACTIVE" -> {
                    views.setTextViewText(R.id.work_widget_action_button, "PAUSE")
                    views.setColorStateList(R.id.work_widget_action_button, "setBackgroundTintList", ColorStateList.valueOf(Color.parseColor("#f59e0b")))
                    views.setTextColor(R.id.work_widget_action_button, Color.parseColor("#1a1002"))
                    views.setOnClickPendingIntent(
                        R.id.work_widget_action_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 1, "pause", activeSessionId, activeSessionVersion)
                    )

                    views.setViewVisibility(R.id.work_widget_finish_button, View.VISIBLE)
                    views.setTextViewText(R.id.work_widget_finish_button, if (isCompactW) "STOP" else "FINISH")
                    views.setOnClickPendingIntent(
                        R.id.work_widget_finish_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 2, "finish", activeSessionId, activeSessionVersion)
                    )
                }
                "PAUSED" -> {
                    views.setTextViewText(R.id.work_widget_action_button, "RESUME")
                    views.setColorStateList(R.id.work_widget_action_button, "setBackgroundTintList", ColorStateList.valueOf(Color.parseColor("#10b981")))
                    views.setTextColor(R.id.work_widget_action_button, Color.parseColor("#07140f"))
                    views.setOnClickPendingIntent(
                        R.id.work_widget_action_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 1, "resume", activeSessionId, activeSessionVersion)
                    )

                    views.setViewVisibility(R.id.work_widget_finish_button, View.VISIBLE)
                    views.setTextViewText(R.id.work_widget_finish_button, if (isCompactW) "STOP" else "FINISH")
                    views.setOnClickPendingIntent(
                        R.id.work_widget_finish_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 2, "finish", activeSessionId, activeSessionVersion)
                    )
                }
                else -> {
                    views.setTextViewText(R.id.work_widget_action_button, if (isCompactW) "START" else "START WORK")
                    views.setColorStateList(R.id.work_widget_action_button, "setBackgroundTintList", ColorStateList.valueOf(Color.parseColor("#10b981")))
                    views.setTextColor(R.id.work_widget_action_button, Color.parseColor("#07140f"))
                    views.setOnClickPendingIntent(
                        R.id.work_widget_action_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 1, "start", null, null)
                    )
                    views.setViewVisibility(R.id.work_widget_finish_button, View.GONE)
                }
            }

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
