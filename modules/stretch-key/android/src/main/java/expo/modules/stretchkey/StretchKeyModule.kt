package expo.modules.stretchkey

import android.util.Base64
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.nio.ByteBuffer
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.experimental.xor

// The password only ever lives in memory: nothing here logs or writes to disk.
class StretchKeyModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StretchKey")

    AsyncFunction("stretch") Coroutine { password: String, salt: String, rounds: Int ->
      withContext(Dispatchers.Default) { stretch(password, salt, rounds) }
    }
  }
}

/** Apart from the module, so that the test on an emulator (src/androidTest) can run it. */
internal fun stretch(password: String, salt: String, rounds: Int): String =
  Base64.encodeToString(pbkdf2(password.toByteArray(Charsets.UTF_8), salt.toByteArray(Charsets.UTF_8), rounds), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

/** Written out, because SecretKeyFactory takes characters and leaves it to the phone which bytes they become.
 *  32 bytes are exactly one block of PBKDF2-HMAC-SHA256. */
internal fun pbkdf2(password: ByteArray, salt: ByteArray, rounds: Int): ByteArray {
  val mac = Mac.getInstance("HmacSHA256")
  mac.init(SecretKeySpec(password, "HmacSHA256"))
  mac.update(salt)
  val last = mac.doFinal(ByteBuffer.allocate(4).putInt(1).array())
  val key = last.copyOf()
  repeat(rounds - 1) {
    mac.update(last)
    mac.doFinal(last, 0)
    for (i in key.indices) key[i] = key[i] xor last[i]
  }
  return key
}
