package expo.modules.pdftext

import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException
import com.tom_roush.pdfbox.text.PDFTextStripper
import com.tom_roush.pdfbox.text.TextPosition
import java.io.InputStream
import java.io.OutputStreamWriter
import java.io.OutputStream
import kotlin.math.abs

// No Expo here, so the test on an emulator (src/androidTest) can run the same code.
object PdfWords {
  /** A PdfResult (src/statement/types.ts). Everything stays in memory, and an error is never passed on: it could quote the statement. */
  fun read(pdf: InputStream, password: String?): Map<String, Any> = try {
    PDDocument.load(pdf, password.orEmpty(), MemoryUsageSetting.setupMainMemoryOnly()).use { document ->
      val words = Words().also { it.writeText(document, OutputStreamWriter(Nowhere)) }.words
      if (words.isEmpty()) unreadable else mapOf("status" to "ok", "words" to words)
    }
  } catch (_: InvalidPasswordException) {
    mapOf("status" to if (password.isNullOrEmpty()) "needs_password" else "wrong_password")
  } catch (_: Exception) {
    unreadable
  } catch (_: OutOfMemoryError) {
    unreadable
  } catch (_: StackOverflowError) { // a damaged file can point at itself
    unreadable
  }

  private val unreadable = mapOf("status" to "unreadable")

  private object Nowhere : OutputStream() {
    override fun write(b: Int) {}
  }

  /** Every word with its box in points, from the top left of the page as the reader sees it: crop box and rotation are applied by PDFBox. */
  private class Words : PDFTextStripper() {
    val words = mutableListOf<Map<String, Any>>()
    private val text = StringBuilder()
    private var x = 0f
    private var end = 0f
    private var base = 0f
    private var size = 0f

    /** One glyph, in the order it is drawn. */
    override fun processTextPosition(glyph: TextPosition) {
      val string = glyph.unicode.orEmpty()
      if (string.isBlank()) return finish()
      val gap = glyph.x - end
      // Many statements leave spaces out and jump to the next word instead. Half a space is enough to tell.
      if (text.isNotEmpty() && (gap > 0.15f * size || gap < -0.5f * size || abs(glyph.y - base) > 0.2f * size)) finish()
      if (text.isEmpty()) {
        x = glyph.x
        end = x
        base = glyph.y
        size = glyph.yScale
      }
      text.append(string)
      end = maxOf(end, glyph.x + glyph.width)
      size = maxOf(size, glyph.yScale)
    }

    override fun writePage() = finish()

    // As high as the font is large and standing on the line, like the words of pdf.js (words.ts).
    private fun finish() {
      if (text.isEmpty()) return
      words += mapOf(
        "text" to text.toString(), "page" to currentPageNo - 1,
        "x" to x.toDouble(), "y" to (base - size).toDouble(), "w" to (end - x).toDouble(), "h" to size.toDouble()
      )
      text.clear()
    }
  }
}
