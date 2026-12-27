package com.chinmaypatil.tracker.widget

import android.content.Context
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
}
