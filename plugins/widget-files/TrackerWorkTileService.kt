package com.chinmaypatil.tracker.widget

import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.annotation.RequiresApi
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@RequiresApi(Build.VERSION_CODES.N)
class TrackerWorkTileService : TileService() {

    private val executor = Executors.newSingleThreadExecutor()
    private val inFlight = AtomicBoolean(false)

    override fun onStartListening() {
        super.onStartListening()
        syncTileUi()
    }

    override fun onClick() {
        super.onClick()
        if (!inFlight.compareAndSet(false, true)) return

        val (status, sessionId, version) = WorkWidgetProvider.readWorkStatusSummary(this)
        if (status == "UNAUTHENTICATED") {
            inFlight.set(false)
            syncTileUi()
            return
        }

        val action = when (status) {
            "ACTIVE" -> "pause"
            "PAUSED" -> "resume"
            else -> "start"
        }

        executor.execute {
            try {
                WorkWidgetProvider.performWorkAction(
                    context = applicationContext,
                    action = action,
                    sessionIdExtra = sessionId,
                    sessionVersionExtra = version,
                    actionAtEpochMs = System.currentTimeMillis(),
                    timeZoneId = TimeZone.getDefault().id
                )
            } finally {
                inFlight.set(false)
                syncTileUi()
            }
        }
    }

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun syncTileUi() {
        val tile = qsTile ?: return
        val (status, _, _) = WorkWidgetProvider.readWorkStatusSummary(this)

        when (status) {
            "UNAUTHENTICATED" -> {
                tile.state = Tile.STATE_UNAVAILABLE
                tile.label = "Work Timer"
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tile.subtitle = "Sign in to Tracker"
                }
            }
            "ACTIVE" -> {
                tile.state = Tile.STATE_ACTIVE
                tile.label = "Work Running"
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tile.subtitle = "Tap to pause"
                }
            }
            "PAUSED" -> {
                tile.state = Tile.STATE_INACTIVE
                tile.label = "Work Paused"
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tile.subtitle = "Tap to resume"
                }
            }
            else -> {
                tile.state = Tile.STATE_INACTIVE
                tile.label = "Start Work"
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    tile.subtitle = "Tap to start"
                }
            }
        }
        tile.updateTile()
    }

    companion object {
        fun requestTileSync(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try {
                    requestListeningState(
                        context,
                        ComponentName(context, TrackerWorkTileService::class.java)
                    )
                } catch (_: Exception) {
                    // Ignore when tile is not added to Quick Settings
                }
            }
        }
    }
}
