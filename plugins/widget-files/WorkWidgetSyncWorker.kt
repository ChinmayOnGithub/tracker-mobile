package com.chinmaypatil.tracker.widget

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

class WorkWidgetSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        return when (WorkWidgetProvider.refreshWorkSnapshot(applicationContext)) {
            WorkWidgetProvider.SyncOutcome.SUCCESS,
            WorkWidgetProvider.SyncOutcome.UNAUTHENTICATED,
            WorkWidgetProvider.SyncOutcome.AUTH_EXPIRED -> Result.success()
            WorkWidgetProvider.SyncOutcome.NETWORK_ERROR -> Result.retry()
        }
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "tracker_work_widget_periodic_sync"
        private const val IMMEDIATE_WORK_NAME = "tracker_work_widget_immediate_sync"

        fun schedulePeriodicSync(context: Context) {
            runCatching {
                val authPrefs = context.getSharedPreferences("TrackerWidgetAuth", Context.MODE_PRIVATE)
                val apiUrl = authPrefs.getString("api_url", null)
                val token = authPrefs.getString("auth_token", null)
                if (apiUrl.isNullOrEmpty() || token.isNullOrEmpty()) return

                val constraints = Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()

                val request = PeriodicWorkRequestBuilder<WorkWidgetSyncWorker>(
                    15, TimeUnit.MINUTES
                )
                    .setConstraints(constraints)
                    .build()

                WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                    PERIODIC_WORK_NAME,
                    ExistingPeriodicWorkPolicy.KEEP,
                    request
                )
            }
        }

        fun enqueueImmediateSync(context: Context) {
            runCatching {
                val constraints = Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()

                val request = OneTimeWorkRequestBuilder<WorkWidgetSyncWorker>()
                    .setConstraints(constraints)
                    .build()

                WorkManager.getInstance(context).enqueueUniqueWork(
                    IMMEDIATE_WORK_NAME,
                    ExistingWorkPolicy.REPLACE,
                    request
                )
            }
        }

        fun cancelPeriodicSync(context: Context) {
            runCatching {
                val wm = WorkManager.getInstance(context)
                wm.cancelUniqueWork(PERIODIC_WORK_NAME)
                wm.cancelUniqueWork(IMMEDIATE_WORK_NAME)
            }
        }
    }
}
