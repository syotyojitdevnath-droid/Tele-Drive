package com.teledrive.app

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import java.util.concurrent.Executors

/**
 * Work Android runs for the app at a time Android chooses, also after a restart of the phone.
 *
 * These jobs are a safety net, not a replacement for the running app: Android decides when they start,
 * a periodic job never runs more often than every 15 minutes, and each run is limited to a few minutes.
 */
object BackgroundJobs {
  const val JOB_RECOVERY = 4101
  const val JOB_FOLDER_CHECK = 4102
  const val JOB_MEDIA_CHANGED = 4103

  private const val RECOVERY_DELAY_MS = 15 * 60_000L
  private const val RECOVERY_REARM_MS = 5 * 60_000L
  private const val FOLDER_CHECK_EVERY_MS = 60 * 60_000L
  private const val FOLDER_CHECK_FLEX_MS = 20 * 60_000L
  private var recoveryArmedAt = 0L

  /**
   * Keeps one reminder job a fixed time ahead while uploads run. It only ever fires when the app stopped
   * without finishing, because every report from the page moves it forward.
   */
  fun armRecovery(context: Context, force: Boolean) {
    val now = SystemClock.elapsedRealtime()
    if (!force && now - recoveryArmedAt < RECOVERY_REARM_MS) return
    recoveryArmedAt = now
    val job = JobInfo.Builder(JOB_RECOVERY, component(context))
      .setMinimumLatency(RECOVERY_DELAY_MS)
      .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
      .setPersisted(true)
      .build()
    schedule(context, job)
  }

  fun cancelRecovery(context: Context) {
    recoveryArmedAt = 0L
    scheduler(context)?.cancel(JOB_RECOVERY)
  }

  /** Checks paired folders about once an hour, and soon after a new photo or video when Android allows. */
  fun updateFolderChecks(context: Context) {
    val scheduler = scheduler(context) ?: return
    if (TransferStore.folders(context).isEmpty()) {
      scheduler.cancel(JOB_FOLDER_CHECK)
      scheduler.cancel(JOB_MEDIA_CHANGED)
      return
    }
    if (scheduler.getPendingJob(JOB_FOLDER_CHECK) == null) {
      val builder = JobInfo.Builder(JOB_FOLDER_CHECK, component(context))
        .setPeriodic(FOLDER_CHECK_EVERY_MS, FOLDER_CHECK_FLEX_MS)
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPersisted(true)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setRequiresBatteryNotLow(true)
      schedule(context, builder.build())
    }
    armMediaTrigger(context)
  }

  /** A content trigger fires once, so it is set again after every run. Android does not keep it over a restart. */
  fun armMediaTrigger(context: Context) {
    if (TransferStore.folders(context).isEmpty()) return
    val flags = JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS
    val job = JobInfo.Builder(JOB_MEDIA_CHANGED, component(context))
      .addTriggerContentUri(JobInfo.TriggerContentUri(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, flags))
      .addTriggerContentUri(JobInfo.TriggerContentUri(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, flags))
      .setTriggerContentUpdateDelay(10_000L)
      .setTriggerContentMaxDelay(2 * 60_000L)
      .build()
    schedule(context, job)
  }

  private fun schedule(context: Context, job: JobInfo) {
    try {
      scheduler(context)?.schedule(job)
    } catch (_: RuntimeException) {
      // Some phones limit or block jobs. Uploads and checks still run whenever the app is open.
    }
  }

  private fun scheduler(context: Context): JobScheduler? =
    context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler

  private fun component(context: Context) = ComponentName(context, BackgroundJobService::class.java)
}

/** The one piece of page work a job is waiting for. */
object PageWork {
  /** Android ends a job after about ten minutes, so the page is asked to wrap up a little earlier. */
  private const val LIMIT_MS = 9 * 60_000L
  private val main = Handler(Looper.getMainLooper())
  private var token = 0
  private var onDone: ((Boolean) -> Unit)? = null

  val isBusy: Boolean get() = onDone != null

  /** Asks the page to do `kind` and calls `done(reschedule)` once, when it answers or the time is up. */
  fun request(kind: String, done: (Boolean) -> Unit): Boolean {
    if (isBusy || !TransferRuntime.pageIsAlive) return false
    val id = ++token
    onDone = done
    TransferRuntime.setJobRunning(true)
    TransferRuntime.emit("background-work") {
      put("id", id)
      put("kind", kind)
    }
    main.postDelayed({ stop(id) }, LIMIT_MS)
    return true
  }

  fun finish(id: Int, reschedule: Boolean) {
    if (id != token) return
    val done = onDone ?: return
    onDone = null
    TransferRuntime.setJobRunning(false)
    done(reschedule)
  }

  /** Ends the current work early. The page pauses running uploads and keeps their checkpoints. */
  fun stop(id: Int = token) {
    if (id != token || !isBusy) return
    TransferRuntime.emit("background-work-ending") { put("id", id) }
    main.postDelayed({ finish(id, reschedule = true) }, 5_000L)
  }
}

class BackgroundJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean = when (params.jobId) {
    BackgroundJobs.JOB_RECOVERY -> resumeUploads(params)
    BackgroundJobs.JOB_FOLDER_CHECK, BackgroundJobs.JOB_MEDIA_CHANGED -> checkFolders(params)
    else -> false
  }

  /** Android needs the time back. Returning true asks for another run later. */
  override fun onStopJob(params: JobParameters): Boolean {
    PageWork.stop()
    return true
  }

  private fun resumeUploads(params: JobParameters): Boolean {
    val left = TransferStore.pendingUploads(this)
    if (left == 0) return false
    if (TransferRuntime.uploads != null) {
      BackgroundJobs.armRecovery(this, force = true)
      return false
    }
    if (PageWork.request("resume-uploads") { again -> jobFinished(params, again) }) return true
    // The page is gone, and with it the Telegram connection. Only the user can open the app again.
    TransferNotifications.showWaiting(this, left)
    return false
  }

  private fun checkFolders(params: JobParameters): Boolean {
    val folders = TransferStore.folders(this)
    if (folders.isEmpty()) return false
    if (PageWork.request("folder-check") { _ -> done(params) }) return true
    worker.execute {
      val changes = folders.mapNotNull { folder -> changedSignature(folder)?.let { folder.id + ":" + it } }
      main.post {
        if (changes.isNotEmpty()) announce(changes.joinToString("|"))
        done(params)
      }
    }
    return true
  }

  private fun done(params: JobParameters) {
    jobFinished(params, false)
    BackgroundJobs.armMediaTrigger(this)
  }

  /** The folder's current signature when its files differ from the last completed sync, else null. */
  private fun changedSignature(folder: CheckedFolder): String? {
    if (folder.signature.isEmpty()) return null
    val listing = try {
      FolderTree.list(contentResolver, Uri.parse(folder.uri))
    } catch (_: FolderUnavailableException) {
      return null
    }
    return listing.signature.takeIf { listing.isComplete && it != folder.signature }
  }

  /** One change gives one notification, however often a job sees it. */
  private fun announce(changes: String) {
    if (TransferStore.notifiedSignature(this) == changes) return
    TransferStore.setNotifiedSignature(this, changes)
    TransferNotifications.showNewFiles(this)
  }

  private companion object {
    val worker = Executors.newSingleThreadExecutor()
    val main = Handler(Looper.getMainLooper())
  }
}
