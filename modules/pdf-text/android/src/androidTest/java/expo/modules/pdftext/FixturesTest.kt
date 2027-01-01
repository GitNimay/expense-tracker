package expo.modules.pdftext

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Reads every PDF in tests/fixtures and writes what it found to files/words, one JSON per PDF: { none, wrong, right } for the
 *  three ways to give a password. scripts/android-words.ts then checks them with the real parser. */
@RunWith(AndroidJUnit4::class)
class FixturesTest {
  @Test
  fun words() {
    val context = InstrumentationRegistry.getInstrumentation().context
    PDFBoxResourceLoader.init(context)
    val out = File(context.filesDir, "words").apply { mkdirs() }
    val pdfs = context.assets.list("")!!.filter { it.endsWith(".pdf") }
    check(pdfs.isNotEmpty())
    for (name in pdfs) {
      fun read(password: String?) = JSONObject(context.assets.open(name).use { PdfWords.read(it, password) })
      val started = System.currentTimeMillis()
      val none = read(null)
      println("$name: ${System.currentTimeMillis() - started} ms")
      val all = JSONObject().put("none", none).put("wrong", read("nope")).put("right", read("TEST1234"))
      File(out, "$name.json").writeText(all.toString())
    }
    File(out, "damaged.json").writeText(JSONObject().put("none", JSONObject(PdfWords.read("not a pdf".byteInputStream(), null))).toString())
  }
}
