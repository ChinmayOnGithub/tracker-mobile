package com.chinmaypatil.tracker.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.net.Uri
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.chinmaypatil.tracker.R
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class TodayWidgetProvider : AppWidgetProvider() {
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

    companion object {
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

        private fun drawTodayProgressBitmap(
            context: Context,
            widthPx: Int,
            heightPx: Int,
            fraction: Float,
            palette: WidgetThemePalette
        ): Bitmap {
            val w = widthPx.coerceAtLeast(48)
            val h = heightPx.coerceAtLeast(6)
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val radiusPx = h / 2f
            val rect = RectF(0f, 0f, w.toFloat(), h.toFloat())
            val clipPath = Path().apply {
                addRoundRect(rect, radiusPx, radiusPx, Path.Direction.CW)
            }

            val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = palette.trackBg
                style = Paint.Style.FILL
            }
            canvas.drawPath(clipPath, trackPaint)

            val clamped = fraction.coerceIn(0f, 1f)
            if (clamped > 0.01f) {
                canvas.save()
                canvas.clipPath(clipPath)
                val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = palette.primary
                    style = Paint.Style.FILL
                }
                canvas.drawRoundRect(
                    RectF(0f, 0f, w * clamped, h.toFloat()),
                    radiusPx,
                    radiusPx,
                    fillPaint
                )
                canvas.restore()
            }

            val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = palette.trackBorder
                style = Paint.Style.STROKE
                strokeWidth = dpToPx(context, 1).coerceAtLeast(1).toFloat()
            }
            canvas.drawPath(clipPath, borderPaint)
            return bmp
        }

        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val palette = loadWidgetThemePalette(context)
            val views = RemoteViews(context.packageName, R.layout.tracker_today_widget)
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            val minWidthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 200)
            val minHeightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 120)

            val isCompactH = minHeightDp < 110
            val isCompactW = minWidthDp < 175
            val isTall = minHeightDp >= 165

            val outerPad = dpToPx(context, if (isCompactH) 8 else if (isTall) 14 else 11)
            val cardPad = dpToPx(context, if (isCompactH) 6 else 8)
            val widgetWpx = dpToPx(context, minWidthDp.coerceIn(120, 560))
            val widgetHpx = dpToPx(context, minHeightDp.coerceIn(72, 420))
            val innerWpx = dpToPx(context, (minWidthDp - 24).coerceIn(100, 520))

            views.setImageViewBitmap(
                R.id.today_widget_bg_image,
                drawRoundedCardBitmap(context, widgetWpx, widgetHpx, 18, palette.background, palette.outerBorder, 1)
            )
            views.setImageViewBitmap(
                R.id.today_widget_card_bg_image,
                drawRoundedCardBitmap(context, innerWpx, (widgetHpx * 0.5f).toInt().coerceAtLeast(44), 12, palette.cardBackground, palette.cardBorder, 1)
            )

            views.setViewPadding(R.id.widget_container, outerPad, outerPad, outerPad, outerPad)
            views.setViewPadding(R.id.widget_next_task_body, cardPad, cardPad, cardPad, cardPad)

            views.setTextColor(R.id.widget_app_name, palette.primary)
            views.setTextColor(R.id.widget_progress_text, palette.textMuted)
            views.setTextColor(R.id.widget_up_next_label, palette.textMuted)
            views.setTextColor(R.id.widget_next_task_title, palette.text)
            views.setTextColor(R.id.widget_next_task_time, palette.primary)

            views.setTextViewTextSize(R.id.widget_app_name, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 11f else 13f)
            views.setTextViewTextSize(R.id.widget_progress_text, TypedValue.COMPLEX_UNIT_SP, if (isCompactW) 10f else 11f)
            views.setTextViewTextSize(R.id.widget_next_task_title, TypedValue.COMPLEX_UNIT_SP, if (isCompactH) 12f else if (isTall) 14f else 13f)
            views.setInt(R.id.widget_next_task_title, "setMaxLines", if (isTall) 2 else 1)
            views.setViewVisibility(R.id.widget_up_next_label, if (isCompactH) View.GONE else View.VISIBLE)
            views.setViewVisibility(R.id.today_widget_progress_image, if (minHeightDp < 85) View.GONE else View.VISIBLE)

            val prefs = context.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
            val snapshotJsonStr = prefs.getString("tracker_widget_snapshot", null)

            var progressPercent = 0
            if (!snapshotJsonStr.isNullOrEmpty()) {
                try {
                    val snapshot = JSONObject(snapshotJsonStr)
                    val snapshotDate = snapshot.optString("date", "")
                    val isStaleDay = snapshotDate.isNotEmpty() && snapshotDate != localTodayStr()

                    if (isStaleDay) {
                        views.setTextViewText(R.id.widget_progress_text, "New Day")
                        progressPercent = 0
                        views.setTextViewText(R.id.widget_next_task_title, "Open Tracker to sync today's tasks")
                        views.setViewVisibility(R.id.widget_next_task_time, View.GONE)
                    } else {
                        val today = snapshot.optJSONObject("today")
                        val completed = today?.optInt("completedCount", 0) ?: 0
                        val total = today?.optInt("totalCount", 0) ?: 0
                        progressPercent = today?.optInt("progressPercent", 0) ?: 0

                        views.setTextViewText(
                            R.id.widget_progress_text,
                            if (isCompactW) "$completed/$total" else "$completed / $total Complete"
                        )

                        val nextTask = today?.optJSONObject("nextTask")
                        if (nextTask != null) {
                            val title = nextTask.optString("title", "No upcoming task")
                            val time = nextTask.optString("time", "")
                            views.setTextViewText(R.id.widget_next_task_title, title)
                            if (time.isNotEmpty() && time != "null" && !isCompactH) {
                                views.setViewVisibility(R.id.widget_next_task_time, View.VISIBLE)
                                views.setTextViewText(R.id.widget_next_task_time, time)
                            } else {
                                views.setViewVisibility(R.id.widget_next_task_time, View.GONE)
                            }
                        } else {
                            views.setTextViewText(
                                R.id.widget_next_task_title,
                                if (total == 0) "No tasks scheduled today" else "All tasks completed!"
                            )
                            views.setViewVisibility(R.id.widget_next_task_time, View.GONE)
                        }
                    }
                } catch (_: Exception) {
                    views.setTextViewText(R.id.widget_progress_text, "Today Tasks")
                    progressPercent = 0
                    views.setTextViewText(R.id.widget_next_task_title, "Tap to open schedule")
                    views.setViewVisibility(R.id.widget_next_task_time, View.GONE)
                }
            } else {
                views.setTextViewText(R.id.widget_progress_text, if (isCompactW) "Sync" else "Sync to load tasks")
                progressPercent = 0
                views.setTextViewText(R.id.widget_next_task_title, "Open Tracker to sync today's tasks")
                views.setViewVisibility(R.id.widget_next_task_time, View.GONE)
            }

            views.setImageViewBitmap(
                R.id.today_widget_progress_image,
                drawTodayProgressBitmap(context, innerWpx, dpToPx(context, 8), progressPercent / 100f, palette)
            )

            // Open the actual Today index route (the app has no /today route).
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("tracker:///")).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_container, pendingIntent)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        fun notifyAllWidgets(context: Context) {
            val appWidgetManager = AppWidgetManager.getInstance(context)
            val thisWidget = ComponentName(context, TodayWidgetProvider::class.java)
            val appWidgetIds = appWidgetManager.getAppWidgetIds(thisWidget)
            for (appWidgetId in appWidgetIds) {
                updateAppWidget(context, appWidgetManager, appWidgetId)
            }
        }
    }
}
