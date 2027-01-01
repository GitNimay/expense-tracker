package expo.modules.pdftext

import android.net.Uri
import android.system.Os
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

// The password and the text only ever live in memory: nothing here logs or writes to disk.
class PdfTextModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PdfText")

    // Off the queue that all modules share, so a long statement holds nothing else up.
    AsyncFunction("extractPdf") Coroutine { uri: Uri, password: String? ->
      withContext(Dispatchers.Default) {
        PDFBoxResourceLoader.init(context)
        val pdf = runCatching { context.contentResolver.openInputStream(uri) }.getOrNull()
        pdf?.use { PdfWords.read(it, password) } ?: mapOf("status" to "unreadable")
      }
    }

    // expo-sqlite keeps its files in files/SQLite. Android encrypts that until the phone is first unlocked after a restart, and no
    // other app can read it; nothing is backed up or moved to a new phone (plugins/android.cjs). This closes the folder to
    // everyone but the app, whatever the file modes inside.
    Function("protectStorage") {
      val folder = File(context.filesDir, "SQLite").apply { mkdirs() }
      Os.chmod(folder.path, 448) // rwx------
    }

    // expo-document-picker copies what was picked to cache/DocumentPicker. An export (settings.tsx) has to outlive the share sheet,
    // which closes before the app it was given to has read it.
    Function("clearPickedFiles") {
      File(context.cacheDir, "DocumentPicker").deleteRecursively()
      context.cacheDir.listFiles { file -> file.name.startsWith("expenses-") }?.forEach { it.delete() }
      Unit
    }
  }
}
