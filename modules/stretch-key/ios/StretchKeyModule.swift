import CommonCrypto
import ExpoModulesCore

// The password only ever lives in memory: nothing here logs or writes to disk.
public class StretchKeyModule: Module {
  public func definition() -> ModuleDefinition {
    Name("StretchKey")

    // AsyncFunction bodies run on a background queue by default, so the UI stays responsive.
    AsyncFunction("stretch") { (password: String, salt: String, rounds: UInt32) throws -> String in
      let secret: [CChar] = Array(password.utf8).map { CChar(bitPattern: $0) }
      let saltBytes: [UInt8] = Array(salt.utf8)
      let length = 32
      var key = [UInt8](repeating: 0, count: length)
      let status = CCKeyDerivationPBKDF(
        CCPBKDFAlgorithm(kCCPBKDF2),
        secret, secret.count,
        saltBytes, saltBytes.count,
        CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), rounds,
        &key, length
      )
      guard status == Int32(kCCSuccess) else {
        throw Exception(name: "StretchKeyException", description: "The key could not be made")
      }
      return Data(key).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
    }
  }
}
