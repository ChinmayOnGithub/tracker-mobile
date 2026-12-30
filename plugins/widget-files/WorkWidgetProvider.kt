package com.chinmaypatil.tracker.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.net.Uri
import android.os.Build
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
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

class WorkWidgetProvider : AppWidgetProvider() {
    enum class SyncOutcome {
        SUCCESS,
        UNAUTHENTICATED,
        AUTH_EXPIRED,
        NETWORK_ERROR
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        WorkWidgetSyncWorker.schedulePeriodicSync(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        WorkWidgetSyncWorker.cancelPeriodicSync(context)
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
        WorkWidgetSyncWorker.schedulePeriodicSync(context)

        val authPrefs = context.getSharedPreferences("TrackerWidgetAuth", Context.MODE_PRIVATE)
        val apiUrl = authPrefs.getString("api_url", null)?.trimEnd('/')
        val token = authPrefs.getString("auth_token", null)
        if (!apiUrl.isNullOrEmpty() && !token.isNullOrEmpty()) {
            val pendingResult = goAsync()
            Thread {
                try {
                    refreshWorkSnapshot(context)
                } finally {
                    pendingResult.finish()
                }
            }.start()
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
                handleWorkActionInBackground(
                    context,
                    action,
                    sessionIdExtra,
                    sessionVersionExtra,
                    actionAtEpochMs,
                    timeZoneId
                )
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

        private const val PREF_STORAGE = "TrackerWidgetStorage"
        private const val KEY_SNAPSHOT = "tracker_widget_snapshot"
        private const val KEY_LAST_SYNC_MS = "last_successful_sync_ms"
        private const val KEY_SYNC_ERROR = "sync_error_state"
        private const val STALE_THRESHOLD_MS = 30L * 60L * 1000L

        private fun localTodayStr(): String {
            return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        }

        private fun formatShortTime(epochMs: Long): String {
            return SimpleDateFormat("HH:mm", Locale.US).format(Date(epochMs))
        }

        private fun dpToPx(context: Context, dp: Int): Int {
            return TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                dp.toFloat(),
                context.resources.displayMetrics
            ).toInt()
        }

        private fun openWorkScreen(context: Context) {
            val launchIntent = Intent(Intent.ACTION_VIEW, Uri.parse("tracker:///work")).apply {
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

        private fun buildWorkJsonFromServer(data: JSONObject): JSONObject {
            val activeSession = data.optJSONObject("activeSession")
            val sessionsForDate = data.optJSONArray("sessionsForDate")
            val sessionForDate = data.optJSONObject("sessionForDate")

            var totalDaySec = 0L
            var lastDateSession: JSONObject? = sessionForDate
            if (sessionsForDate != null && sessionsForDate.length() > 0) {
                for (i in 0 until sessionsForDate.length()) {
                    val s = sessionsForDate.optJSONObject(i) ?: continue
                    totalDaySec += s.optLong("elapsedSeconds", s.optLong("durationSeconds", 0L))
                    lastDateSession = s
                }
            } else if (sessionForDate != null) {
                totalDaySec = sessionForDate.optLong("elapsedSeconds", sessionForDate.optLong("durationSeconds", 0L))
            }

            // Reconcile explicitly from server authority: never resurrect a finished/idle timer.
            val primary = activeSession ?: lastDateSession
            val rawStatus = primary?.optString("status", "IDLE")?.ifEmpty { "IDLE" } ?: "IDLE"
            val primaryStatus = when (rawStatus) {
                "ACTIVE", "PAUSED", "COMPLETED", "IDLE" -> rawStatus
                else -> "IDLE"
            }
            val primaryElapsed = primary?.optLong("elapsedSeconds", primary.optLong("durationSeconds", 0L)) ?: 0L
            val sid = primary?.optString("id", "") ?: ""

            return JSONObject().apply {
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
        }

        fun refreshWorkSnapshot(context: Context): SyncOutcome {
            val authPrefs = context.getSharedPreferences("TrackerWidgetAuth", Context.MODE_PRIVATE)
            val apiUrl = authPrefs.getString("api_url", null)?.trimEnd('/')
            val token = authPrefs.getString("auth_token", null)
            val prefs = context.getSharedPreferences(PREF_STORAGE, Context.MODE_PRIVATE)

            if (apiUrl.isNullOrEmpty() || token.isNullOrEmpty()) {
                prefs.edit().putString(KEY_SYNC_ERROR, "UNAUTHENTICATED").commit()
                notifyAllWidgets(context)
                return SyncOutcome.UNAUTHENTICATED
            }

            val today = localTodayStr()
            val tz = URLEncoder.encode(TimeZone.getDefault().id, "UTF-8")
            val endpoint = "$apiUrl/api/mobile/v1/work/session?date=$today&timeZone=$tz&_t=${System.currentTimeMillis()}"

            return try {
                val (code, body) = httpRequest(endpoint, "GET", token)
                when {
                    code == 401 -> {
                        prefs.edit().putString(KEY_SYNC_ERROR, "AUTH_EXPIRED").commit()
                        notifyAllWidgets(context)
                        SyncOutcome.AUTH_EXPIRED
                    }
                    code in 200..299 -> {
                        val data = JSONObject(body).optJSONObject("data")
                        if (data != null) {
                            val existingStr = prefs.getString(KEY_SNAPSHOT, null)
                            val snapshot = if (!existingStr.isNullOrEmpty()) {
                                runCatching { JSONObject(existingStr) }.getOrElse { JSONObject() }
                            } else {
                                JSONObject()
                            }

                            val nowMs = System.currentTimeMillis()
                            snapshot.put("version", 1)
                            snapshot.put("date", today)
                            snapshot.put("generatedAtEpochMs", nowMs)
                            snapshot.put("work", buildWorkJsonFromServer(data))
                            if (!snapshot.has("today")) {
                                snapshot.put("today", JSONObject().apply {
                                    put("completedCount", 0)
                                    put("totalCount", 0)
                                    put("progressPercent", 0)
                                })
                            }

                            prefs.edit()
                                .putString(KEY_SNAPSHOT, snapshot.toString())
                                .putLong(KEY_LAST_SYNC_MS, nowMs)
                                .putString(KEY_SYNC_ERROR, "")
                                .commit()
                            notifyAllWidgets(context)
                            SyncOutcome.SUCCESS
                        } else {
                            prefs.edit().putString(KEY_SYNC_ERROR, "NETWORK_ERROR").commit()
                            notifyAllWidgets(context)
                            SyncOutcome.NETWORK_ERROR
                        }
                    }
                    else -> {
                        prefs.edit().putString(KEY_SYNC_ERROR, "NETWORK_ERROR").commit()
                        notifyAllWidgets(context)
                        SyncOutcome.NETWORK_ERROR
                    }
                }
            } catch (_: Exception) {
                prefs.edit().putString(KEY_SYNC_ERROR, "NETWORK_ERROR").commit()
                notifyAllWidgets(context)
                SyncOutcome.NETWORK_ERROR
            }
        }

        fun readWorkStatusSummary(context: Context): Triple<String, String?, Long?> {
            val authPrefs = context.getSharedPreferences("TrackerWidgetAuth", Context.MODE_PRIVATE)
            val apiUrl = authPrefs.getString("api_url", null)?.trimEnd('/')
            val token = authPrefs.getString("auth_token", null)
            if (apiUrl.isNullOrEmpty() || token.isNullOrEmpty()) {
                return Triple("UNAUTHENTICATED", null, null)
            }
            val prefs = context.getSharedPreferences(PREF_STORAGE, Context.MODE_PRIVATE)
            val snapshotJsonStr = prefs.getString(KEY_SNAPSHOT, null) ?: return Triple("IDLE", null, null)
            return try {
                val snapshot = JSONObject(snapshotJsonStr)
                val snapshotDate = snapshot.optString("date", "")
                val isStaleDay = snapshotDate.isNotEmpty() && snapshotDate != localTodayStr()
                val work = snapshot.optJSONObject("work") ?: return Triple("IDLE", null, null)
                val rawStatus = work.optString("status", if (work.optBoolean("isActive", false)) "ACTIVE" else "IDLE")
                val status = if (isStaleDay && rawStatus != "ACTIVE" && rawStatus != "PAUSED") "IDLE" else rawStatus
                val sessionId = work.optString("sessionId", "").ifEmpty { work.optString("activeSessionId", "") }.takeIf { it.isNotEmpty() }
                val version = work.optLong("sessionVersion", -1L).let { if (it > 0L) it else work.optLong("activeSessionVersion", -1L) }.takeIf { it > 0L }
                Triple(status, sessionId, version)
            } catch (_: Exception) {
                Triple("IDLE", null, null)
            }
        }

        fun performWorkAction(
            context: Context,
            action: String,
            sessionIdExtra: String? = null,
            sessionVersionExtra: Long? = null,
            actionAtEpochMs: Long = System.currentTimeMillis(),
            timeZoneId: String = TimeZone.getDefault().id
        ) {
            handleWorkActionInBackground(
                context,
                action,
                sessionIdExtra,
                sessionVersionExtra,
                actionAtEpochMs,
                timeZoneId
            )
        }

        private fun handleWorkActionInBackground(
            context: Context,
            action: String,
            sessionIdExtra: String?,
            sessionVersionExtra: Long?,
            actionAtEpochMs: Long,
            timeZoneId: String
        ) {
            if (action == "refresh") {
                val outcome = refreshWorkSnapshot(context)
                if (outcome == SyncOutcome.AUTH_EXPIRED || outcome == SyncOutcome.UNAUTHENTICATED) {
                    openWorkScreen(context)
                }
                return
            }

            val authPrefs = context.getSharedPreferences("TrackerWidgetAuth", Context.MODE_PRIVATE)
            val apiUrl = authPrefs.getString("api_url", null)?.trimEnd('/')
            val token = authPrefs.getString("auth_token", null)

            if (apiUrl.isNullOrEmpty() || token.isNullOrEmpty()) {
                openWorkScreen(context)
                return
            }

            val today = localTodayStr()
            val endpoint = "$apiUrl/api/mobile/v1/work/session"

            try {
                var targetSessionId = sessionIdExtra
                var expectedVersion = sessionVersionExtra

                if (action != "start" && (targetSessionId.isNullOrEmpty() || expectedVersion == null)) {
                    val tz = URLEncoder.encode(timeZoneId, "UTF-8")
                    val (getCode, getBody) = httpRequest("$endpoint?date=$today&timeZone=$tz&_t=${System.currentTimeMillis()}", "GET", token)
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
                            refreshWorkSnapshot(context)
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
                        openWorkScreen(context)
                        return
                    }
                }

                when (mutationResult.first) {
                    in 200..299 -> refreshWorkSnapshot(context)
                    409 -> {
                        // Version conflict (e.g. session was already updated/finished on web):
                        // Reconcile widget cleanly with authoritative server state without leaving app.
                        refreshWorkSnapshot(context)
                    }
                    401 -> {
                        context.getSharedPreferences(PREF_STORAGE, Context.MODE_PRIVATE)
                            .edit()
                            .putString(KEY_SYNC_ERROR, "AUTH_EXPIRED")
                            .commit()
                        notifyAllWidgets(context)
                        openWorkScreen(context)
                    }
                    else -> {
                        // e.g., another date has an active session -> sync snapshot and open Work screen
                        refreshWorkSnapshot(context)
                        openWorkScreen(context)
                    }
                }
            } catch (_: Exception) {
                context.getSharedPreferences(PREF_STORAGE, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_SYNC_ERROR, "NETWORK_ERROR")
                    .commit()
                notifyAllWidgets(context)
            }
        }

        private fun formatDurationDigits(totalSec: Long): String {
            val safe = totalSec.coerceAtLeast(0L)
            val hrs = safe / 3600L
            val mins = (safe % 3600L) / 60L
            val secs = safe % 60L
            return String.format(Locale.US, "%02d:%02d:%02d", hrs, mins, secs)
        }

        private fun drawPatternedProgressBar(
            context: Context,
            widthPx: Int,
            heightPx: Int,
            completedFraction: Float,
            ongoingFraction: Float,
            palette: WidgetThemePalette
        ): Bitmap {
            val w = widthPx.coerceAtLeast(48)
            val h = heightPx.coerceAtLeast(10)
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val radiusPx = h / 2f
            val trackRect = RectF(0f, 0f, w.toFloat(), h.toFloat())
            val clipPath = Path().apply {
                addRoundRect(trackRect, radiusPx, radiusPx, Path.Direction.CW)
            }

            val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = palette.trackBg
                style = Paint.Style.FILL
            }
            val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = palette.trackBorder
                style = Paint.Style.STROKE
                strokeWidth = dpToPx(context, 1).coerceAtLeast(1).toFloat()
            }
            canvas.drawPath(clipPath, trackPaint)

            canvas.save()
            canvas.clipPath(clipPath)

            val compEnd = (w * completedFraction.coerceIn(0f, 1f))
            val ongoingEnd = (compEnd + w * ongoingFraction.coerceIn(0f, 1f - completedFraction.coerceIn(0f, 1f)))

            if (compEnd > 0.5f) {
                val greenPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = palette.success
                    style = Paint.Style.FILL
                }
                canvas.drawRoundRect(RectF(0f, 0f, compEnd, h.toFloat()), radiusPx, radiusPx, greenPaint)
            }

            if (ongoingEnd > compEnd + 0.5f) {
                val primaryPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = palette.primary
                    style = Paint.Style.FILL
                }
                canvas.drawRoundRect(RectF(compEnd, 0f, ongoingEnd, h.toFloat()), radiusPx, radiusPx, primaryPaint)
            }

            // Diagonal 35deg translucent white candy stripes matching WorkSessionCard
            if (ongoingEnd > 1f) {
                canvas.save()
                canvas.clipRect(0f, 0f, ongoingEnd, h.toFloat())
                val stripePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.argb(62, 255, 255, 255)
                    style = Paint.Style.FILL
                }
                val stripeW = dpToPx(context, 5).coerceAtLeast(3).toFloat()
                val step = dpToPx(context, 13).coerceAtLeast(8).toFloat()
                val slant = h * 0.7f
                var x = -slant
                while (x < ongoingEnd + slant) {
                    val stripePath = Path().apply {
                        moveTo(x, h.toFloat())
                        lineTo(x + stripeW, h.toFloat())
                        lineTo(x + stripeW + slant, 0f)
                        lineTo(x + slant, 0f)
                        close()
                    }
                    canvas.drawPath(stripePath, stripePaint)
                    x += step
                }
                canvas.restore()
            }

            canvas.restore()
            canvas.drawPath(clipPath, borderPaint)
            return bmp
        }

        private fun renderEmptyWorkState(
            context: Context,
            views: RemoteViews,
            subtitle: String,
            statusNote: String?,
            isCompactW: Boolean,
            barW: Int,
            barH: Int,
            palette: WidgetThemePalette
        ) {
            views.setChronometer(R.id.work_widget_chronometer, SystemClock.elapsedRealtime(), null, false)
            views.setViewVisibility(R.id.work_widget_chronometer, View.GONE)
            views.setViewVisibility(R.id.work_widget_hours_text, View.VISIBLE)
            if (!statusNote.isNullOrEmpty()) {
                views.setViewVisibility(R.id.work_widget_status_line, View.VISIBLE)
                views.setTextViewText(R.id.work_widget_status_line, statusNote)
                views.setTextColor(R.id.work_widget_status_line, palette.warning)
            } else {
                views.setViewVisibility(R.id.work_widget_status_line, View.GONE)
            }
            views.setTextViewText(R.id.work_widget_hours_text, "00:00:00")
            views.setTextColor(R.id.work_widget_hours_text, palette.textMuted)
            views.setTextViewText(R.id.work_widget_subtitle, subtitle)
            views.setTextViewText(R.id.work_widget_weekly_text, if (isCompactW) "0.00h" else "0.00h / 40.00h")
            views.setImageViewBitmap(
                R.id.work_widget_patterned_bar,
                drawPatternedProgressBar(context, barW, barH, 0f, 0f, palette)
            )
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
            val palette = loadWidgetThemePalette(context)
            val views = RemoteViews(context.packageName, R.layout.tracker_work_widget)
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            val minWidthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 220)
            val minHeightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 160)

            val isCompactH = minHeightDp < 135
            val isVeryCompactH = minHeightDp < 105
            val isCompactW = minWidthDp < 190
            val isTall = minHeightDp >= 195

            // Dynamic responsive spacing & big hero digit sizing matching WorkSessionCard
            val outerPad = dpToPx(context, if (isVeryCompactH) 6 else if (isCompactH) 8 else 10)
            val cardPadH = dpToPx(context, if (isVeryCompactH) 8 else 10)
            val cardPadV = dpToPx(context, if (isVeryCompactH) 4 else if (isCompactH) 6 else 8)
            val widgetWpx = dpToPx(context, minWidthDp.coerceIn(140, 580))
            val widgetHpx = dpToPx(context, minHeightDp.coerceIn(96, 480))
            val barWidthPx = dpToPx(context, (minWidthDp - 20).coerceIn(140, 560))
            val barHeightPx = dpToPx(context, if (isTall) 16 else 14)

            // Apply live Material 3 / Light / Dark / Wallpaper palette surfaces
            views.setImageViewBitmap(
                R.id.work_widget_bg_image,
                drawRoundedCardBitmap(context, widgetWpx, widgetHpx, 18, palette.background, palette.outerBorder, 1)
            )
            views.setImageViewBitmap(
                R.id.work_widget_card_bg_image,
                drawRoundedCardBitmap(context, barWidthPx, (widgetHpx * 0.55f).toInt().coerceAtLeast(64), 12, palette.cardBackground, palette.cardBorder, 1)
            )
            views.setImageViewBitmap(
                R.id.work_widget_refresh_bg_image,
                drawRoundedCardBitmap(context, dpToPx(context, 28), dpToPx(context, 26), 8, palette.refreshBg, palette.cardBorder, 1)
            )
            views.setTextColor(R.id.work_widget_refresh_text, palette.text)
            views.setTextColor(R.id.work_widget_subtitle, palette.textMuted)
            views.setTextColor(R.id.work_widget_weekly_label, palette.textMuted)
            views.setTextColor(R.id.work_widget_weekly_text, palette.text)

            views.setViewPadding(R.id.work_widget_container, outerPad, outerPad, outerPad, outerPad)
            views.setViewPadding(R.id.work_widget_card_body, cardPadH, cardPadV, dpToPx(context, 36), cardPadV)

            val heroTextSp = if (isVeryCompactH) 22f else if (isCompactH) 28f else if (isTall) 36f else 32f
            views.setTextViewTextSize(R.id.work_widget_chronometer, TypedValue.COMPLEX_UNIT_SP, heroTextSp)
            views.setTextViewTextSize(R.id.work_widget_hours_text, TypedValue.COMPLEX_UNIT_SP, heroTextSp)
            views.setTextViewTextSize(R.id.work_widget_subtitle, TypedValue.COMPLEX_UNIT_SP, if (isTall) 11.5f else 10.5f)
            views.setTextViewTextSize(R.id.work_widget_weekly_label, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 9.5f else 10.5f)
            views.setTextViewText(
                R.id.work_widget_weekly_label,
                if (isCompactW) "Office Week" else "Weekly Office Presence"
            )
            views.setTextViewTextSize(R.id.work_widget_action_button, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 10f else 11f)
            views.setTextViewTextSize(R.id.work_widget_finish_button, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 10f else 11f)

            views.setViewVisibility(R.id.work_widget_subtitle, if (isVeryCompactH) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.work_widget_weekly_row, if (isVeryCompactH) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.work_widget_patterned_bar, View.VISIBLE)
            views.setViewVisibility(R.id.work_widget_actions_row, View.VISIBLE)
            views.setViewVisibility(R.id.work_widget_action_wrap, View.VISIBLE)

            val prefs = context.getSharedPreferences(PREF_STORAGE, Context.MODE_PRIVATE)
            val snapshotJsonStr = prefs.getString(KEY_SNAPSHOT, null)
            val lastSyncMs = prefs.getLong(KEY_LAST_SYNC_MS, 0L)
            val syncError = prefs.getString(KEY_SYNC_ERROR, "") ?: ""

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
                        val nowMs = System.currentTimeMillis()
                        val driftSeconds = if (status == "ACTIVE" && generatedAtEpochMs > 0L) {
                            ((nowMs - generatedAtEpochMs) / 1000L).coerceAtLeast(0L)
                        } else {
                            0L
                        }
                        val liveElapsedSeconds = elapsedSeconds + driftSeconds
                        val baseDailyHours = if (isStaleDay && status == "IDLE") 0.0 else work.optDouble("dailyTotalHours", elapsedSeconds / 3600.0)
                        val liveDailyHours = if (status == "ACTIVE") baseDailyHours + (driftSeconds / 3600.0) else baseDailyHours
                        val baseWeeklyOffice = work.optDouble("weeklyOfficeHours", work.optDouble("weeklyTotalHours", 0.0))
                        val isOfficeSession = mode == "OFFICE" && (status == "ACTIVE" || status == "PAUSED")
                        val liveWeeklyOffice = if (status == "ACTIVE" && mode == "OFFICE") {
                            baseWeeklyOffice + (driftSeconds / 3600.0)
                        } else {
                            baseWeeklyOffice
                        }
                        val currentOfficeHours = if (isOfficeSession) (liveElapsedSeconds / 3600.0) else 0.0
                        val completedOfficeHours = (liveWeeklyOffice - currentOfficeHours).coerceAtLeast(0.0)
                        val weeklyGoal = work.optDouble("weeklyGoal", 40.0).let { if (it > 0.0) it else 40.0 }

                        val isSyncOld = lastSyncMs > 0L && status == "ACTIVE" && (nowMs - lastSyncMs) > STALE_THRESHOLD_MS
                        val isStale = syncError == "NETWORK_ERROR" || syncError == "AUTH_EXPIRED" || isSyncOld

                        val statusLabel: String? = when {
                            syncError == "AUTH_EXPIRED" -> "SIGN IN REQUIRED"
                            isStale && status == "ACTIVE" -> "LIVE • OFFLINE"
                            isStale -> "$status • OFFLINE"
                            status == "ACTIVE" && mode.isNotEmpty() -> "ACTIVE • $mode"
                            status == "PAUSED" && mode.isNotEmpty() -> "PAUSED • $mode"
                            status == "COMPLETED" && mode.isNotEmpty() -> "COMPLETED • $mode"
                            else -> null
                        }
                        if (statusLabel != null) {
                            views.setViewVisibility(R.id.work_widget_status_line, View.VISIBLE)
                            views.setTextViewText(R.id.work_widget_status_line, statusLabel)
                            views.setTextColor(
                                R.id.work_widget_status_line,
                                when {
                                    syncError == "AUTH_EXPIRED" || syncError == "NETWORK_ERROR" -> palette.warning
                                    status == "ACTIVE" -> palette.primary
                                    status == "PAUSED" -> palette.warning
                                    else -> palette.success
                                }
                            )
                        } else {
                            views.setViewVisibility(R.id.work_widget_status_line, View.GONE)
                        }

                        val staleNote = when {
                            syncError == "AUTH_EXPIRED" -> "Session expired • Tap to sign in"
                            isStale && lastSyncMs > 0L -> "Synced ${formatShortTime(lastSyncMs)} • Offline"
                            isStale -> "Offline • Cached data"
                            else -> null
                        }

                        if (status == "ACTIVE" && syncError != "AUTH_EXPIRED") {
                            val baseElapsedRealtime = SystemClock.elapsedRealtime() - (liveElapsedSeconds * 1000L)
                            views.setChronometer(R.id.work_widget_chronometer, baseElapsedRealtime, null, true)
                            views.setTextColor(R.id.work_widget_chronometer, palette.primary)
                            views.setViewVisibility(R.id.work_widget_chronometer, View.VISIBLE)
                            views.setViewVisibility(R.id.work_widget_hours_text, View.GONE)
                            views.setTextViewText(
                                R.id.work_widget_subtitle,
                                staleNote ?: String.format(Locale.US, "%.2fh tracked today", liveDailyHours)
                            )
                        } else {
                            views.setChronometer(R.id.work_widget_chronometer, SystemClock.elapsedRealtime(), null, false)
                            views.setViewVisibility(R.id.work_widget_chronometer, View.GONE)
                            views.setViewVisibility(R.id.work_widget_hours_text, View.VISIBLE)
                            when (status) {
                                "PAUSED" -> {
                                    views.setTextViewText(R.id.work_widget_hours_text, formatDurationDigits(liveElapsedSeconds))
                                    views.setTextColor(R.id.work_widget_hours_text, palette.warning)
                                    views.setTextViewText(
                                        R.id.work_widget_subtitle,
                                        staleNote ?: String.format(Locale.US, "%.2fh tracked today", liveDailyHours)
                                    )
                                }
                                "COMPLETED" -> {
                                    views.setTextViewText(R.id.work_widget_hours_text, String.format(Locale.US, "%.2fh", liveDailyHours))
                                    views.setTextColor(R.id.work_widget_hours_text, palette.success)
                                    views.setTextViewText(
                                        R.id.work_widget_subtitle,
                                        staleNote ?: "Logged today • Tap Start for another"
                                    )
                                }
                                else -> {
                                    views.setTextViewText(R.id.work_widget_hours_text, "00:00:00")
                                    views.setTextColor(R.id.work_widget_hours_text, palette.textMuted)
                                    views.setTextViewText(
                                        R.id.work_widget_subtitle,
                                        staleNote ?: if (isStaleDay) "New day • Tap Start to track" else "Tap Start to track work"
                                    )
                                }
                            }
                        }

                        val compFrac = (completedOfficeHours / weeklyGoal).toFloat().coerceIn(0f, 1f)
                        val curFrac = (currentOfficeHours / weeklyGoal).toFloat().coerceIn(0f, (1f - compFrac).coerceAtLeast(0f))
                        views.setTextViewText(
                            R.id.work_widget_weekly_text,
                            String.format(Locale.US, "%.2fh / %.2fh", liveWeeklyOffice, weeklyGoal)
                        )
                        views.setImageViewBitmap(
                            R.id.work_widget_patterned_bar,
                            drawPatternedProgressBar(context, barWidthPx, barHeightPx, compFrac, curFrac, palette)
                        )
                    } else {
                        renderEmptyWorkState(context, views, "Tap Start to track work", null, isCompactW, barWidthPx, barHeightPx, palette)
                    }
                } catch (_: Exception) {
                    renderEmptyWorkState(context, views, "Tap to open Work Tracker", null, isCompactW, barWidthPx, barHeightPx, palette)
                }
            } else {
                renderEmptyWorkState(
                    context,
                    views,
                    if (syncError == "UNAUTHENTICATED" || syncError == "AUTH_EXPIRED") "Sign in to sync work data" else "Open Tracker to sync work data",
                    if (syncError == "AUTH_EXPIRED") "SIGN IN REQUIRED" else null,
                    isCompactW,
                    barWidthPx,
                    barHeightPx,
                    palette
                )
            }

            // Route card taps directly to Work Tracker (/work); keep refresh & action buttons separate.
            val openWorkIntent = Intent(Intent.ACTION_VIEW, Uri.parse("tracker:///work")).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openPendingIntent = PendingIntent.getActivity(
                context,
                (appWidgetId * 10) + 9,
                openWorkIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.work_widget_timer_card, openPendingIntent)

            // Refresh button fetches authoritative server state directly
            views.setOnClickPendingIntent(
                R.id.work_widget_refresh_button,
                buildWorkActionPendingIntent(context, appWidgetId, 3, "refresh", null, null)
            )

            val btnHpx = dpToPx(context, 34)
            val halfBtnW = (barWidthPx / 2).coerceAtLeast(80)

            // Action button executes directly in background via broadcast receiver (does not open app)
            when (currentStatus) {
                "ACTIVE" -> {
                    views.setTextViewText(R.id.work_widget_action_button, "PAUSE")
                    views.setImageViewBitmap(
                        R.id.work_widget_action_bg_image,
                        drawRoundedCardBitmap(context, halfBtnW, btnHpx, 10, palette.warning, palette.warning, 0)
                    )
                    views.setTextColor(R.id.work_widget_action_button, Color.parseColor("#1a1002"))
                    views.setOnClickPendingIntent(
                        R.id.work_widget_action_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 1, "pause", activeSessionId, activeSessionVersion)
                    )

                    views.setViewVisibility(R.id.work_widget_finish_wrap, View.VISIBLE)
                    views.setImageViewBitmap(
                        R.id.work_widget_finish_bg_image,
                        drawRoundedCardBitmap(context, halfBtnW, btnHpx, 10, palette.danger, palette.danger, 0)
                    )
                    views.setTextColor(R.id.work_widget_finish_button, Color.WHITE)
                    views.setTextViewText(R.id.work_widget_finish_button, if (isCompactW) "STOP" else "FINISH")
                    views.setOnClickPendingIntent(
                        R.id.work_widget_finish_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 2, "finish", activeSessionId, activeSessionVersion)
                    )
                }
                "PAUSED" -> {
                    views.setTextViewText(R.id.work_widget_action_button, "RESUME")
                    views.setImageViewBitmap(
                        R.id.work_widget_action_bg_image,
                        drawRoundedCardBitmap(context, halfBtnW, btnHpx, 10, palette.success, palette.success, 0)
                    )
                    views.setTextColor(R.id.work_widget_action_button, Color.parseColor("#07140f"))
                    views.setOnClickPendingIntent(
                        R.id.work_widget_action_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 1, "resume", activeSessionId, activeSessionVersion)
                    )

                    views.setViewVisibility(R.id.work_widget_finish_wrap, View.VISIBLE)
                    views.setImageViewBitmap(
                        R.id.work_widget_finish_bg_image,
                        drawRoundedCardBitmap(context, halfBtnW, btnHpx, 10, palette.danger, palette.danger, 0)
                    )
                    views.setTextColor(R.id.work_widget_finish_button, Color.WHITE)
                    views.setTextViewText(R.id.work_widget_finish_button, if (isCompactW) "STOP" else "FINISH")
                    views.setOnClickPendingIntent(
                        R.id.work_widget_finish_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 2, "finish", activeSessionId, activeSessionVersion)
                    )
                }
                else -> {
                    views.setTextViewText(R.id.work_widget_action_button, if (isCompactW) "START" else "START WORK")
                    views.setImageViewBitmap(
                        R.id.work_widget_action_bg_image,
                        drawRoundedCardBitmap(context, barWidthPx, btnHpx, 10, palette.primary, palette.primary, 0)
                    )
                    views.setTextColor(R.id.work_widget_action_button, palette.onPrimary)
                    views.setOnClickPendingIntent(
                        R.id.work_widget_action_button,
                        buildWorkActionPendingIntent(context, appWidgetId, 1, "start", null, null)
                    )
                    views.setViewVisibility(R.id.work_widget_finish_wrap, View.GONE)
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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                TrackerWorkTileService.requestTileSync(context)
            }
        }
    }
}
