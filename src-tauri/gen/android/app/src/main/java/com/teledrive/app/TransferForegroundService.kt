package com.teledrive.app

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.content.ContextCompat

/**
 * Tells Android that a transfer the user started is still running, so the process is not paused or
 * killed when the app is hidden or the screen is locked. The bytes are sent by the page, not here.
 *
 * It runs only while [TransferRuntime] has work and holds a wake lock only while bytes are being sent.
 */
class TransferForegroundService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private var networkCallback: ConnectivityManager.NetworkCallback? = null
  private val main = Handler(Looper.getMainLooper())

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_PAUSE) TransferRuntime.emit("pause-requested")
    // Android expects startForeground() soon after startForegroundService(), even when the work has
    // ended in the meantime. Show the notification first, then leave if there is nothing to do.
    val shown = show()
    if (!shown || !TransferRuntime.needsService) leave()
    return START_NOT_STICKY
  }

  /** Android 15 and later allow data transfer services about six hours a day in the background. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    TransferRuntime.interrupt(applicationContext, StopReason.TIME_LIMIT)
    leave()
  }

  /** The user closed the app from the recent apps list, which also ends the page. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (TransferRuntime.needsService) TransferRuntime.interrupt(applicationContext, StopReason.APP_CLOSED)
    leave()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    releaseWakeLock()
    stopWaitingForNetwork()
    if (instance === this) instance = null
    super.onDestroy()
  }

  /** Shows the current state. Returns false when Android refuses to keep the service in front. */
  private fun show(): Boolean {
    val uploads = TransferRuntime.uploads
    val status = uploads ?: TransferRuntime.watching
    val notification = TransferNotifications.ongoing(this, status, canPause = uploads != null)
    val shown = try {
      enterForeground(notification)
      true
    } catch (_: IllegalStateException) {
      false
    } catch (_: SecurityException) {
      false
    }
    val sending = uploads != null && !uploads.waiting
    if (shown && sending) holdWakeLock() else releaseWakeLock()
    if (shown && uploads?.waiting == true) waitForNetwork() else stopWaitingForNetwork()
    return shown
  }

  private fun enterForeground(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(TransferNotifications.ID_ONGOING, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(TransferNotifications.ID_ONGOING, notification)
    }
  }

  private fun leave() {
    releaseWakeLock()
    stopWaitingForNetwork()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  /** Every report extends the lock by a fixed slice, so it can never be held forever. */
  private fun holdWakeLock() {
    val lock = wakeLock ?: run {
      val power = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TeleDrive:transfer").apply { setReferenceCounted(false) }
        .also { wakeLock = it }
    }
    lock.acquire(WAKE_LOCK_SLICE_MS)
  }

  private fun releaseWakeLock() {
    wakeLock?.let { if (it.isHeld) it.release() }
  }

  /** Without a network the CPU may sleep. This wakes the page as soon as a network is back. */
  private fun waitForNetwork() {
    if (networkCallback != null) return
    val connectivity = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        main.post {
          if (TransferRuntime.uploads?.waiting != true) return@post
          holdWakeLock()
          TransferRuntime.emit("network-available")
        }
      }
    }
    try {
      connectivity.registerDefaultNetworkCallback(callback)
      networkCallback = callback
    } catch (_: RuntimeException) {
      // The page also listens for the browser's own "online" event.
    }
  }

  private fun stopWaitingForNetwork() {
    val callback = networkCallback ?: return
    networkCallback = null
    val connectivity = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
    try {
      connectivity.unregisterNetworkCallback(callback)
    } catch (_: IllegalArgumentException) {
      // Already unregistered.
    }
  }

  companion object {
    const val ACTION_PAUSE = "com.teledrive.app.transfer.PAUSE"
    private const val WAKE_LOCK_SLICE_MS = 5 * 60_000L

    private var instance: TransferForegroundService? = null

    /**
     * Starts, updates or stops the service to match [TransferRuntime]. Returns null on success, or a
     * short reason when Android does not allow a start now (it only allows one while the app is visible).
     */
    fun sync(context: Context): String? {
      val running = instance
      if (!TransferRuntime.needsService) {
        running?.leave()
        return null
      }
      if (running != null) {
        if (running.show()) return null
        running.leave()
        return "refused"
      }
      return try {
        ContextCompat.startForegroundService(context, Intent(context, TransferForegroundService::class.java))
        null
      } catch (_: IllegalStateException) {
        "background-start-not-allowed"
      } catch (_: SecurityException) {
        "not-permitted"
      }
    }
  }
}
