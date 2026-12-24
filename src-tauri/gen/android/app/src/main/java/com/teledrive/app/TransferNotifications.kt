package com.teledrive.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.util.Locale

/** Builds every notification. None of them contains a file name, a folder name or account details. */
object TransferNotifications {
  const val ID_ONGOING = 4001
  private const val ID_PAUSED = 4002
  private const val ID_RESULT = 4003
  private const val ID_NEW_FILES = 4004
  private const val CHANNEL_TRANSFERS = "teledrive_transfers"
  private const val CHANNEL_ALERTS = "teledrive_alerts"

  const val ROUTE_TRANSFERS = "transfers"
  const val ROUTE_FOLDER_SYNC = "folder-sync"

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val text = localized(context)
    val transfers = NotificationChannel(
      CHANNEL_TRANSFERS,
      text.getString(R.string.channel_transfers),
      NotificationManager.IMPORTANCE_LOW
    ).apply { description = text.getString(R.string.channel_transfers_description) }
    val alerts = NotificationChannel(
      CHANNEL_ALERTS,
      text.getString(R.string.channel_alerts),
      NotificationManager.IMPORTANCE_DEFAULT
    ).apply { description = text.getString(R.string.channel_alerts_description) }
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    manager.createNotificationChannel(transfers)
    manager.createNotificationChannel(alerts)
  }

  fun ongoing(context: Context, status: TransferStatus?, canPause: Boolean): Notification {
    ensureChannels(context)
    val text = localized(context)
    val builder = NotificationCompat.Builder(context, CHANNEL_TRANSFERS)
      .setSmallIcon(R.drawable.ic_stat_transfer)
      .setContentTitle(status?.title ?: text.getString(R.string.app_name))
      .setContentText(status?.text)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setShowWhen(false)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentIntent(openApp(context, status?.route ?: ROUTE_TRANSFERS))
    if (canPause) {
      val percent = status?.percent
      if (status?.waiting != true) builder.setProgress(100, percent ?: 0, percent == null)
      val pause = PendingIntent.getService(
        context,
        1,
        Intent(context, TransferForegroundService::class.java).setAction(TransferForegroundService.ACTION_PAUSE),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      builder.addAction(0, text.getString(R.string.action_pause), pause)
    }
    return builder.build()
  }

  fun showPaused(context: Context, reason: StopReason, left: Int) {
    val text = localized(context)
    val body = when (reason) {
      StopReason.TIME_LIMIT -> R.string.paused_time_limit
      StopReason.APP_CLOSED -> R.string.paused_app_closed
      StopReason.NOT_RESPONDING -> R.string.paused_by_android
    }
    alert(
      context, ID_PAUSED, ROUTE_TRANSFERS,
      text.resources.getQuantityString(R.plurals.uploads_waiting, left, left),
      text.getString(body)
    )
  }

  /** A reminder from the recovery job: uploads are still waiting and the app is not running. */
  fun showWaiting(context: Context, left: Int) {
    val text = localized(context)
    alert(
      context, ID_PAUSED, ROUTE_TRANSFERS,
      text.resources.getQuantityString(R.plurals.uploads_waiting, left, left),
      text.getString(R.string.tap_to_continue)
    )
  }

  /** The end result, shown only while the app is not visible. */
  fun showResult(context: Context, title: String, body: String, route: String) =
    alert(context, ID_RESULT, route, title, body)

  fun showNewFiles(context: Context) {
    val text = localized(context)
    alert(
      context, ID_NEW_FILES, ROUTE_FOLDER_SYNC,
      text.getString(R.string.new_files_title), text.getString(R.string.new_files_body)
    )
  }

  fun clearPaused(context: Context) {
    val manager = NotificationManagerCompat.from(context)
    manager.cancel(ID_PAUSED)
    manager.cancel(ID_NEW_FILES)
  }

  fun areAllowed(context: Context): Boolean = NotificationManagerCompat.from(context).areNotificationsEnabled()

  private fun alert(context: Context, id: Int, route: String, title: String, body: String) {
    if (!areAllowed(context)) return
    ensureChannels(context)
    val notification = NotificationCompat.Builder(context, CHANNEL_ALERTS)
      .setSmallIcon(R.drawable.ic_stat_transfer)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setAutoCancel(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(openApp(context, route))
      .build()
    try {
      NotificationManagerCompat.from(context).notify(id, notification)
    } catch (_: SecurityException) {
      // The permission was withdrawn between the check and this call.
    }
  }

  private fun openApp(context: Context, route: String): PendingIntent {
    val intent = Intent(context, MainActivity::class.java)
      .setAction(Intent.ACTION_MAIN)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      .putExtra(TransferRuntime.EXTRA_ROUTE, route)
    return PendingIntent.getActivity(
      context, route.hashCode(), intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  /** Text follows the language chosen in the app, which can differ from the phone's language. */
  private fun localized(context: Context): Context {
    val language = TransferStore.language(context) ?: return context
    val configuration = Configuration(context.resources.configuration)
    configuration.setLocale(Locale.forLanguageTag(language))
    return context.createConfigurationContext(configuration)
  }
}
