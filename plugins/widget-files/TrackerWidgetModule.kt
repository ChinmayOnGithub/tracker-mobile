package com.chinmaypatil.tracker.widget

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Build
import android.util.TypedValue
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise
import org.json.JSONObject

internal data class WidgetThemePalette(
    val isDark: Boolean,
    val background: Int,
    val cardBackground: Int,
    val cardBorder: Int,
    val outerBorder: Int,
    val refreshBg: Int,
    val trackBg: Int,
    val trackBorder: Int,
    val text: Int,
    val textMuted: Int,
    val primary: Int,
    val onPrimary: Int,
    val success: Int,
    val warning: Int,
    val danger: Int
)

private fun parseColorSafe(hex: String?, fallback: Int): Int {
    if (hex.isNullOrEmpty()) return fallback
    return try {
        Color.parseColor(hex)
    } catch (_: Exception) {
        fallback
    }
}

private fun dpToPxWidget(context: Context, dp: Int): Int {
    return TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        dp.toFloat(),
        context.resources.displayMetrics
    ).toInt()
}

internal fun drawRoundedCardBitmap(
    context: Context,
    widthPx: Int,
    heightPx: Int,
    cornerDp: Int,
    fillColor: Int,
    strokeColor: Int,
    strokeDp: Int = 1
): Bitmap {
    val w = widthPx.coerceAtLeast(16)
    val h = heightPx.coerceAtLeast(16)
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    val strokePx = if (strokeDp > 0) dpToPxWidget(context, strokeDp).coerceAtLeast(1).toFloat() else 0f
    val halfStroke = strokePx / 2f
    val rect = RectF(halfStroke, halfStroke, w - halfStroke, h - halfStroke)
    val r = dpToPxWidget(context, cornerDp).toFloat().coerceAtMost(minOf(w, h) / 2f)

    val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = fillColor
        style = Paint.Style.FILL
    }
    canvas.drawRoundRect(rect, r, r, fillPaint)

    if (strokePx > 0f) {
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = strokeColor
            style = Paint.Style.STROKE
            strokeWidth = strokePx
        }
        canvas.drawRoundRect(rect, r, r, strokePaint)
    }
    return bmp
}

internal fun loadWidgetThemePalette(context: Context): WidgetThemePalette {
    val prefs = context.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
    val raw = prefs.getString("tracker_widget_theme", null)
    val osDark = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    val parsed = if (!raw.isNullOrEmpty()) runCatching { JSONObject(raw) }.getOrNull() else null
    val mode = parsed?.optString("mode", "system") ?: "system"
    val accent = parsed?.optString("accent", "coral") ?: "coral"
    val isDark = if (mode == "system") osDark else (parsed?.optBoolean("isDark", osDark) ?: osDark)

    // When Material You dynamic colors + system mode are active, re-sample Android 12+ resources
    // directly so launcher widgets follow OS light/dark & wallpaper changes even if app is asleep.
    if (accent == "dynamic" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        return if (isDark) {
            WidgetThemePalette(
                isDark = true,
                background = ContextCompat.getColor(context, android.R.color.system_neutral1_900),
                cardBackground = ContextCompat.getColor(context, android.R.color.system_neutral1_800),
                cardBorder = ContextCompat.getColor(context, android.R.color.system_neutral2_700),
                outerBorder = ContextCompat.getColor(context, android.R.color.system_neutral2_700),
                refreshBg = ContextCompat.getColor(context, android.R.color.system_neutral1_700),
                trackBg = ContextCompat.getColor(context, android.R.color.system_neutral1_700),
                trackBorder = ContextCompat.getColor(context, android.R.color.system_neutral2_600),
                text = ContextCompat.getColor(context, android.R.color.system_neutral1_100),
                textMuted = ContextCompat.getColor(context, android.R.color.system_neutral2_200),
                primary = ContextCompat.getColor(context, android.R.color.system_accent1_200),
                onPrimary = ContextCompat.getColor(context, android.R.color.system_accent1_800),
                success = Color.parseColor("#22c55e"),
                warning = Color.parseColor("#f59e0b"),
                danger = Color.parseColor("#ef4444")
            )
        } else {
            WidgetThemePalette(
                isDark = false,
                background = ContextCompat.getColor(context, android.R.color.system_neutral1_10),
                cardBackground = ContextCompat.getColor(context, android.R.color.system_neutral1_100),
                cardBorder = ContextCompat.getColor(context, android.R.color.system_neutral2_200),
                outerBorder = ContextCompat.getColor(context, android.R.color.system_neutral2_200),
                refreshBg = ContextCompat.getColor(context, android.R.color.system_neutral1_200),
                trackBg = ContextCompat.getColor(context, android.R.color.system_neutral1_200),
                trackBorder = ContextCompat.getColor(context, android.R.color.system_neutral2_300),
                text = ContextCompat.getColor(context, android.R.color.system_neutral1_900),
                textMuted = ContextCompat.getColor(context, android.R.color.system_neutral2_700),
                primary = ContextCompat.getColor(context, android.R.color.system_accent1_600),
                onPrimary = ContextCompat.getColor(context, android.R.color.system_accent1_0),
                success = Color.parseColor("#16a34a"),
                warning = Color.parseColor("#d97706"),
                danger = Color.parseColor("#dc2626")
            )
        }
    }

    val defBg = Color.parseColor(if (isDark) "#090b0e" else "#f8fafc")
    val defCard = Color.parseColor(if (isDark) "#14171d" else "#ffffff")
    val defBorder = Color.parseColor(if (isDark) "#272d37" else "#e2e8f0")
    val defRaised = Color.parseColor(if (isDark) "#1a1f27" else "#f1f5f9")
    val defText = Color.parseColor(if (isDark) "#f8fafc" else "#0f172a")
    val defMuted = Color.parseColor(if (isDark) "#94a3b8" else "#475569")
    val defPrimary = Color.parseColor("#ff7557")
    val defOnPrimary = Color.parseColor("#000000")
    val defSuccess = Color.parseColor(if (isDark) "#22c55e" else "#16a34a")
    val defWarning = Color.parseColor(if (isDark) "#f59e0b" else "#d97706")
    val defDanger = Color.parseColor(if (isDark) "#ef4444" else "#dc2626")

    // If mode == "system" and OS flipped since last save, use OS-matched neutrals + saved primary
    if (parsed != null && (mode != "system" || parsed.optBoolean("isDark", osDark) == osDark)) {
        return WidgetThemePalette(
            isDark = isDark,
            background = parseColorSafe(parsed.optString("background"), defBg),
            cardBackground = parseColorSafe(parsed.optString("cardBackground"), defCard),
            cardBorder = parseColorSafe(parsed.optString("cardBorder"), defBorder),
            outerBorder = parseColorSafe(parsed.optString("outerBorder"), defBorder),
            refreshBg = parseColorSafe(parsed.optString("refreshBg"), defRaised),
            trackBg = parseColorSafe(parsed.optString("trackBg"), defRaised),
            trackBorder = parseColorSafe(parsed.optString("trackBorder"), defBorder),
            text = parseColorSafe(parsed.optString("text"), defText),
            textMuted = parseColorSafe(parsed.optString("textMuted"), defMuted),
            primary = parseColorSafe(parsed.optString("primary"), defPrimary),
            onPrimary = parseColorSafe(parsed.optString("onPrimary"), defOnPrimary),
            success = parseColorSafe(parsed.optString("success"), defSuccess),
            warning = parseColorSafe(parsed.optString("warning"), defWarning),
            danger = parseColorSafe(parsed.optString("danger"), defDanger)
        )
    }

    return WidgetThemePalette(
        isDark = isDark,
        background = defBg,
        cardBackground = defCard,
        cardBorder = defBorder,
        outerBorder = defBorder,
        refreshBg = defRaised,
        trackBg = defRaised,
        trackBorder = defBorder,
        text = defText,
        textMuted = defMuted,
        primary = parseColorSafe(parsed?.optString("primary"), defPrimary),
        onPrimary = parseColorSafe(parsed?.optString("onPrimary"), defOnPrimary),
        success = defSuccess,
        warning = defWarning,
        danger = defDanger
    )
}

class TrackerWidgetModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String {
        return "TrackerWidgetModule"
    }

    @ReactMethod
    fun updateWidgetSnapshot(json: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
            val editor = prefs.edit().putString("tracker_widget_snapshot", json)
            if (json.isNullOrEmpty()) {
                editor.remove("last_successful_sync_ms").remove("sync_error_state")
            } else {
                editor.putLong("last_successful_sync_ms", System.currentTimeMillis())
                    .putString("sync_error_state", "")
            }
            editor.apply()
            TodayWidgetProvider.notifyAllWidgets(reactContext)
            WorkWidgetProvider.notifyAllWidgets(reactContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WIDGET_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getWidgetSnapshot(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
            promise.resolve(prefs.getString("tracker_widget_snapshot", null))
        } catch (e: Exception) {
            promise.reject("WIDGET_READ_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun reloadAllWidgets(promise: Promise) {
        try {
            TodayWidgetProvider.notifyAllWidgets(reactContext)
            WorkWidgetProvider.notifyAllWidgets(reactContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WIDGET_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setWidgetTheme(themeJson: String, promise: Promise) {
        try {
            reactContext.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
                .edit()
                .putString("tracker_widget_theme", themeJson)
                .commit()
            TodayWidgetProvider.notifyAllWidgets(reactContext)
            WorkWidgetProvider.notifyAllWidgets(reactContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WIDGET_THEME_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setWidgetAuth(apiUrl: String?, token: String?, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences("TrackerWidgetAuth", Context.MODE_PRIVATE)
            val editor = prefs.edit()
            if (token.isNullOrEmpty() || apiUrl.isNullOrEmpty()) {
                editor.remove("api_url")
                editor.remove("auth_token")
            } else {
                editor.putString("api_url", apiUrl.trimEnd('/'))
                editor.putString("auth_token", token)
            }
            editor.apply()
            if (token.isNullOrEmpty() || apiUrl.isNullOrEmpty()) {
                WorkWidgetSyncWorker.cancelPeriodicSync(reactContext)
                reactContext.getSharedPreferences("TrackerWidgetStorage", Context.MODE_PRIVATE)
                    .edit()
                    .putString("sync_error_state", "UNAUTHENTICATED")
                    .apply()
                WorkWidgetProvider.notifyAllWidgets(reactContext)
            } else {
                WorkWidgetSyncWorker.schedulePeriodicSync(reactContext)
                WorkWidgetSyncWorker.enqueueImmediateSync(reactContext)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WIDGET_AUTH_ERROR", e.message, e)
        }
    }

    private fun resolveSystemColorHex(resId: Int): String {
        val colorInt = ContextCompat.getColor(reactContext, resId)
        return String.format("#%06x", 0xFFFFFF and colorInt)
    }

    @ReactMethod
    fun getDynamicColors(isDark: Boolean, promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                promise.resolve(null)
                return
            }
            val map = Arguments.createMap()
            if (isDark) {
                map.putString("primary", resolveSystemColorHex(android.R.color.system_accent1_200))
                map.putString("onPrimary", resolveSystemColorHex(android.R.color.system_accent1_800))
                map.putString("primaryContainer", resolveSystemColorHex(android.R.color.system_accent1_700))
                map.putString("onPrimaryContainer", resolveSystemColorHex(android.R.color.system_accent1_100))
                map.putString("secondary", resolveSystemColorHex(android.R.color.system_accent2_200))
                map.putString("onSecondary", resolveSystemColorHex(android.R.color.system_accent2_800))
                map.putString("secondaryContainer", resolveSystemColorHex(android.R.color.system_accent2_700))
                map.putString("onSecondaryContainer", resolveSystemColorHex(android.R.color.system_accent2_100))
                map.putString("tertiary", resolveSystemColorHex(android.R.color.system_accent3_200))
                map.putString("onTertiary", resolveSystemColorHex(android.R.color.system_accent3_800))
                map.putString("tertiaryContainer", resolveSystemColorHex(android.R.color.system_accent3_700))
                map.putString("onTertiaryContainer", resolveSystemColorHex(android.R.color.system_accent3_100))
                map.putString("background", resolveSystemColorHex(android.R.color.system_neutral1_900))
                map.putString("surface", resolveSystemColorHex(android.R.color.system_neutral1_900))
                map.putString("surfaceDim", resolveSystemColorHex(android.R.color.system_neutral1_900))
                map.putString("surfaceBright", resolveSystemColorHex(android.R.color.system_neutral1_700))
                map.putString("surfaceVariant", resolveSystemColorHex(android.R.color.system_neutral2_700))
                map.putString("surfaceContainerLowest", resolveSystemColorHex(android.R.color.system_neutral1_1000))
                map.putString("surfaceContainerLow", resolveSystemColorHex(android.R.color.system_neutral1_900))
                map.putString("surfaceContainer", resolveSystemColorHex(android.R.color.system_neutral1_800))
                map.putString("surfaceContainerHigh", resolveSystemColorHex(android.R.color.system_neutral1_700))
                map.putString("surfaceContainerHighest", resolveSystemColorHex(android.R.color.system_neutral1_700))
                map.putString("onSurface", resolveSystemColorHex(android.R.color.system_neutral1_100))
                map.putString("onSurfaceVariant", resolveSystemColorHex(android.R.color.system_neutral2_200))
                map.putString("inverseSurface", resolveSystemColorHex(android.R.color.system_neutral1_100))
                map.putString("inverseOnSurface", resolveSystemColorHex(android.R.color.system_neutral1_800))
                map.putString("inversePrimary", resolveSystemColorHex(android.R.color.system_accent1_600))
                map.putString("outline", resolveSystemColorHex(android.R.color.system_neutral2_400))
                map.putString("outlineVariant", resolveSystemColorHex(android.R.color.system_neutral2_700))
            } else {
                map.putString("primary", resolveSystemColorHex(android.R.color.system_accent1_600))
                map.putString("onPrimary", resolveSystemColorHex(android.R.color.system_accent1_0))
                map.putString("primaryContainer", resolveSystemColorHex(android.R.color.system_accent1_100))
                map.putString("onPrimaryContainer", resolveSystemColorHex(android.R.color.system_accent1_900))
                map.putString("secondary", resolveSystemColorHex(android.R.color.system_accent2_600))
                map.putString("onSecondary", resolveSystemColorHex(android.R.color.system_accent2_0))
                map.putString("secondaryContainer", resolveSystemColorHex(android.R.color.system_accent2_100))
                map.putString("onSecondaryContainer", resolveSystemColorHex(android.R.color.system_accent2_900))
                map.putString("tertiary", resolveSystemColorHex(android.R.color.system_accent3_600))
                map.putString("onTertiary", resolveSystemColorHex(android.R.color.system_accent3_0))
                map.putString("tertiaryContainer", resolveSystemColorHex(android.R.color.system_accent3_100))
                map.putString("onTertiaryContainer", resolveSystemColorHex(android.R.color.system_accent3_900))
                map.putString("background", resolveSystemColorHex(android.R.color.system_neutral1_10))
                map.putString("surface", resolveSystemColorHex(android.R.color.system_neutral1_10))
                map.putString("surfaceDim", resolveSystemColorHex(android.R.color.system_neutral1_100))
                map.putString("surfaceBright", resolveSystemColorHex(android.R.color.system_neutral1_0))
                map.putString("surfaceVariant", resolveSystemColorHex(android.R.color.system_neutral2_100))
                map.putString("surfaceContainerLowest", resolveSystemColorHex(android.R.color.system_neutral1_0))
                map.putString("surfaceContainerLow", resolveSystemColorHex(android.R.color.system_neutral1_50))
                map.putString("surfaceContainer", resolveSystemColorHex(android.R.color.system_neutral1_100))
                map.putString("surfaceContainerHigh", resolveSystemColorHex(android.R.color.system_neutral1_200))
                map.putString("surfaceContainerHighest", resolveSystemColorHex(android.R.color.system_neutral1_200))
                map.putString("onSurface", resolveSystemColorHex(android.R.color.system_neutral1_900))
                map.putString("onSurfaceVariant", resolveSystemColorHex(android.R.color.system_neutral2_700))
                map.putString("inverseSurface", resolveSystemColorHex(android.R.color.system_neutral1_800))
                map.putString("inverseOnSurface", resolveSystemColorHex(android.R.color.system_neutral1_50))
                map.putString("inversePrimary", resolveSystemColorHex(android.R.color.system_accent1_200))
                map.putString("outline", resolveSystemColorHex(android.R.color.system_neutral2_500))
                map.putString("outlineVariant", resolveSystemColorHex(android.R.color.system_neutral2_200))
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }
}
