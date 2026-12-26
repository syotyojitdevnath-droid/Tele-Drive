package com.teledrive.app

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private var webViewHost: TransferWebViewHost? = null
  private var appWebView: WebView? = null
  private var isActivityResumed = false
  private var privacyCover: View? = null

  /** False once the WebView, and with it the Telegram session, is gone. */
  internal val hasWebView: Boolean get() = appWebView != null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    TransferRuntime.attach(this)
    super.onCreate(savedInstanceState)
    TransferNotifications.ensureChannels(this)
    TransferNotifications.clearPaused(this)
    TransferRuntime.captureRoute(intent)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // The page runs in its own process. Keep that process as important as the app when hidden.
      webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
    }
  }

  /** wry hands the WebView over through this call. It is placed in a host that can keep it awake. */
  override fun setContentView(view: View?) {
    if (view !is WebView) {
      super.setContentView(view)
      return
    }
    val host = TransferWebViewHost(this)
    host.addView(view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    host.setKeepVisible(TransferRuntime.keepsWebViewAwake)
    webViewHost = host
    super.setContentView(host)
  }

  /**
   * Lets Android pause the page when the activity is hidden, except while a transfer needs it.
   * `onPause` in wry pauses the WebView, so an upload needs an explicit resume afterwards.
   * Background Lock does not change this. It only covers the screen.
   */
  internal fun applyWebViewState() {
    val awake = TransferRuntime.keepsWebViewAwake
    webViewHost?.setKeepVisible(awake)
    if (isActivityResumed) return
    val webView = appWebView ?: return
    if (awake) webView.onResume() else webView.onPause()
  }

  private fun backgroundLockEnabled(): Boolean {
    return getSharedPreferences("teledrive", Context.MODE_PRIVATE).getBoolean("background_lock", true)
  }

  /** Blank the recents preview before Android snapshots the activity. Uploads keep running. */
  private fun protectRecents() {
    if (!backgroundLockEnabled()) return
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    val host = webViewHost ?: return
    if (privacyCover != null) return
    val cover = FrameLayout(this).apply {
      setBackgroundColor(Color.parseColor("#101114"))
      isClickable = true
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }
    val label = TextView(this).apply {
      text = "TeleDrive"
      setTextColor(Color.WHITE)
      textSize = 18f
      gravity = Gravity.CENTER
    }
    cover.addView(label, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    host.addView(cover, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    privacyCover = cover
  }

  private fun clearRecentsProtection() {
    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    privacyCover?.let { cover -> (cover.parent as? FrameLayout)?.removeView(cover) }
    privacyCover = null
  }

  override fun onUserLeaveHint() {
    protectRecents()
    super.onUserLeaveHint()
  }

  override fun onResume() {
    super.onResume()
    isActivityResumed = true
    clearRecentsProtection()
  }

  override fun onPause() {
    protectRecents()
    super.onPause()
    isActivityResumed = false
    applyWebViewState()
  }

  override fun onStart() {
    super.onStart()
    TransferRuntime.setForeground(true)
    TransferNotifications.clearPaused(this)
  }

  override fun onStop() {
    super.onStop()
    TransferRuntime.setForeground(false)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    TransferRuntime.captureRoute(intent)
  }

  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    // Before Android 12, Back on the first screen closes the activity and with it the upload.
    if (isTaskRoot && TransferRuntime.keepsWebViewAwake) {
      moveTaskToBack(true)
      return
    }
    @Suppress("DEPRECATION")
    super.onBackPressed()
  }

  override fun onDestroy() {
    // The process may end right after super.onDestroy(), so record the interruption first.
    if (!isChangingConfigurations) {
      appWebView = null
      webViewHost = null
      TransferRuntime.detach(this)
    }
    super.onDestroy()
  }
}
