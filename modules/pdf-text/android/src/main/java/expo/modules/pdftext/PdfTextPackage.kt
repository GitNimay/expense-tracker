package expo.modules.pdftext

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Keeps amounts out of the recent-apps view, which on the iPhone is the Cover in src/ui/lock.tsx: Android takes its picture too early for that. */
class PdfTextPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context) = listOf(object : ReactActivityLifecycleListener {
    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity.setRecentsScreenshotEnabled(false)
      // Older phones can only refuse every screenshot, also the owner's own.
      else activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
  })
}
