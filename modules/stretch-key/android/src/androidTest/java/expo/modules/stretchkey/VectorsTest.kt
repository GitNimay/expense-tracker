package expo.modules.stretchkey

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

/** The two examples in docs/accounts.md. If these change, nobody can sign in any more. */
@RunWith(AndroidJUnit4::class)
class VectorsTest {
  @Test
  fun keys() {
    for ((email, password, key) in listOf(
      Triple("test.user@example.com", "correct horse battery", "9jMHiACHwBBZ3ji0H9BYoeiNDs36IKC8q-Lvt-GcyNA"),
      Triple("a@b.co", "pässwörd ₹ 1234", "Ci2pDvchPXUc5X6ce8R35KrdatYKzmVsibBf13jC2eI")
    )) {
      val started = System.currentTimeMillis()
      assertEquals(key, stretch(password, "expense-tracker|v1|$email", 600_000))
      println("600000 rounds: ${System.currentTimeMillis() - started} ms")
    }
  }
}
