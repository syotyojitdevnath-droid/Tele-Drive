package com.teledrive.app

import android.content.Context
import android.view.View
import android.widget.FrameLayout

/**
 * Parent view of the app's WebView.
 *
 * A WebView slows its page down once its window is hidden. While uploads run, this view keeps telling
 * the WebView, and only the WebView, that the window is visible. The activity itself is hidden as usual.
 */
class TransferWebViewHost(context: Context) : FrameLayout(context) {
  private var keepVisible = false
  private var actualVisibility = View.VISIBLE

  fun setKeepVisible(keep: Boolean) {
    if (keepVisible == keep) return
    keepVisible = keep
    super.dispatchWindowVisibilityChanged(if (keep) View.VISIBLE else actualVisibility)
  }

  override fun dispatchWindowVisibilityChanged(visibility: Int) {
    actualVisibility = visibility
    super.dispatchWindowVisibilityChanged(if (keepVisible) View.VISIBLE else visibility)
  }
}
