package com.chinmaypatil.tracker.widget

import android.content.Context
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise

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
                map.putString("surfaceContainerLowest", resolveSystemColorHex(android.R.color.system_neutral1_1000))
                map.putString("surfaceContainerLow", resolveSystemColorHex(android.R.color.system_neutral1_900))
                map.putString("surfaceContainer", resolveSystemColorHex(android.R.color.system_neutral1_800))
                map.putString("surfaceContainerHigh", resolveSystemColorHex(android.R.color.system_neutral1_700))
                map.putString("surfaceContainerHighest", resolveSystemColorHex(android.R.color.system_neutral1_700))
                map.putString("onSurface", resolveSystemColorHex(android.R.color.system_neutral1_50))
                map.putString("onSurfaceVariant", resolveSystemColorHex(android.R.color.system_neutral2_200))
                map.putString("outline", resolveSystemColorHex(android.R.color.system_neutral2_600))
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
                map.putString("background", resolveSystemColorHex(android.R.color.system_neutral1_50))
                map.putString("surface", resolveSystemColorHex(android.R.color.system_neutral1_0))
                map.putString("surfaceContainerLowest", resolveSystemColorHex(android.R.color.system_neutral1_0))
                map.putString("surfaceContainerLow", resolveSystemColorHex(android.R.color.system_neutral1_50))
                map.putString("surfaceContainer", resolveSystemColorHex(android.R.color.system_neutral1_100))
                map.putString("surfaceContainerHigh", resolveSystemColorHex(android.R.color.system_neutral1_200))
                map.putString("surfaceContainerHighest", resolveSystemColorHex(android.R.color.system_neutral1_200))
                map.putString("onSurface", resolveSystemColorHex(android.R.color.system_neutral1_900))
                map.putString("onSurfaceVariant", resolveSystemColorHex(android.R.color.system_neutral2_700))
                map.putString("outline", resolveSystemColorHex(android.R.color.system_neutral2_300))
                map.putString("outlineVariant", resolveSystemColorHex(android.R.color.system_neutral2_200))
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }
}
