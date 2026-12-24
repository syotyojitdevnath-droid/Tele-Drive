package com.teledrive.app

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import app.tauri.plugin.Channel
import app.tauri.plugin.JSObject
import java.lang.ref.WeakReference

/** What the page last reported about a transfer. `percent` is null when it is unknown. */
data class TransferStatus(
  val title: String,
  val text: String,
  val percent: Int?,
  /** True while nothing is being sent, for example without a network. The CPU may sleep then. */
  val waiting: Boolean,
  val route: String
)

/** Why uploads stopped although some are left. */
enum class StopReason { APP_CLOSED, TIME_LIMIT, NOT_RESPONDING }

/**
 * State shared by the activity, the bridge plugin, the foreground service and the background jobs.
 *
 * Uploads run in the app's WebView, where the Telegram session lives. Native code never sees that
 * session. It only keeps the page alive while there is work, shows what the page reports, and records
 * what is left when Android stops the app. All members are used on the main thread.
 */
object TransferRuntime {
  const val EXTRA_ROUTE = "teledrive.route"
  /** The page reports at least every 15 seconds while uploads run. Measured in time the CPU is awake. */
  private const val SILENCE_LIMIT_MS = 3 * 60_000L
  /** While the page waits (no network), the CPU may sleep between reports. */
  private const val WAITING_SILENCE_LIMIT_MS = 20 * 60_000L

  private val main = Handler(Looper.getMainLooper())
  private var activity = WeakReference<MainActivity>(null)
  private var events: Channel? = null
  private var pendingRoute: String? = null
  private var lastReportAt = 0L

  var uploads: TransferStatus? = null
    private set
  var watching: TransferStatus? = null
    private set
  private var jobRunning = false
  var isForeground = false
    private set

  val needsService: Boolean get() = uploads != null || watching != null
  val keepsWebViewAwake: Boolean get() = needsService || jobRunning
  /** The page can run work right now. False after the app was closed, even if a job starts the process. */
  val pageIsAlive: Boolean get() = activity.get()?.hasWebView == true && events != null

  fun attach(activity: MainActivity) {
    this.activity = WeakReference(activity)
  }

  fun detach(activity: MainActivity) {
    if (this.activity.get() !== activity) return
    val context = activity.applicationContext
    this.activity = WeakReference(null)
    events = null
    if (uploads != null) interrupt(context, StopReason.APP_CLOSED) else stopWatching(context)
  }

  fun setEventChannel(channel: Channel) {
    events = channel
  }

  fun emit(type: String, fill: JSObject.() -> Unit = {}) {
    val payload = JSObject().apply { put("type", type) }.apply(fill)
    events?.send(payload)
  }

  fun setForeground(foreground: Boolean) {
    if (isForeground == foreground) return
    isForeground = foreground
    emit("app-state") { put("foreground", foreground) }
  }

  fun captureRoute(intent: Intent?) {
    val route = intent?.getStringExtra(EXTRA_ROUTE) ?: return
    intent.removeExtra(EXTRA_ROUTE)
    pendingRoute = route
    emit("open-route") { put("route", route) }
  }

  /** The screen a notification asked for, handed out once. */
  fun takeRoute(): String? = pendingRoute.also { pendingRoute = null }

  /** Starts or updates the upload session. Returns null, or why Android refused the service. */
  fun reportUploads(context: Context, status: TransferStatus, pending: Int): String? {
    lastReportAt = SystemClock.uptimeMillis()
    val first = uploads == null
    uploads = status
    TransferStore.setPendingUploads(context, pending)
    BackgroundJobs.armRecovery(context, force = first)
    main.removeCallbacks(silenceCheck)
    main.postDelayed(silenceCheck, silenceLimit())
    applyWebViewState()
    return TransferForegroundService.sync(context)
  }

  /** Ends the upload session. `pending` counts uploads that still have to be finished later. */
  fun finishUploads(context: Context, pending: Int) {
    uploads = null
    main.removeCallbacks(silenceCheck)
    TransferStore.setPendingUploads(context, pending)
    if (pending > 0) BackgroundJobs.armRecovery(context, force = true) else BackgroundJobs.cancelRecovery(context)
    applyWebViewState()
    TransferForegroundService.sync(context)
  }

  fun setWatching(context: Context, status: TransferStatus?): String? {
    watching = status
    applyWebViewState()
    return TransferForegroundService.sync(context)
  }

  fun setJobRunning(running: Boolean) {
    jobRunning = running
    applyWebViewState()
  }

  /**
   * Uploads cannot go on. The queue and the checkpoints are already stored by the page, so this only
   * tells the user and leaves a job that reminds them later.
   */
  fun interrupt(context: Context, reason: StopReason) {
    val left = TransferStore.pendingUploads(context)
    val hadUploads = uploads != null
    uploads = null
    watching = null
    main.removeCallbacks(silenceCheck)
    emit("service-stopped") { put("reason", reason.name) }
    applyWebViewState()
    TransferForegroundService.sync(context)
    if (hadUploads && left > 0) {
      TransferNotifications.showPaused(context, reason, left)
      BackgroundJobs.armRecovery(context, force = true)
    }
  }

  private fun stopWatching(context: Context) {
    watching = null
    TransferForegroundService.sync(context)
  }

  private fun applyWebViewState() {
    activity.get()?.applyWebViewState()
  }

  private fun silenceLimit(): Long =
    if (uploads?.waiting == true) WAITING_SILENCE_LIMIT_MS else SILENCE_LIMIT_MS

  /** A progress notification must not outlive the work it shows, so a silent page ends the session. */
  private val silenceCheck = object : Runnable {
    override fun run() {
      if (uploads == null) return
      val silentFor = SystemClock.uptimeMillis() - lastReportAt
      if (silentFor < silenceLimit()) {
        main.postDelayed(this, silenceLimit() - silentFor)
        return
      }
      activity.get()?.applicationContext?.let { interrupt(it, StopReason.NOT_RESPONDING) }
    }
  }
}
