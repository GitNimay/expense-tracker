import ExpoModulesCore
import PDFKit

// The password and the text only ever live in memory: nothing here logs or writes to disk.
public class PdfTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PdfText")

    // AsyncFunction bodies run on a background queue by default, so the UI stays responsive.
    AsyncFunction("extractPdf") { (url: URL, password: String?) -> [String: Any] in
      guard let document = PDFDocument(url: url) else {
        return ["status": "unreadable"]
      }
      if document.isLocked {
        guard let password = password, !password.isEmpty else {
          return ["status": "needs_password"]
        }
        guard document.unlock(withPassword: password) else {
          return ["status": "wrong_password"]
        }
      }
      let words = PdfWords.words(in: document)
      return words.isEmpty ? ["status": "unreadable"] : ["status": "ok", "words": words]
    }

    // expo-sqlite keeps its files in Documents/SQLite, which iOS would otherwise back up.
    Function("protectStorage") { () throws in
      let files = FileManager.default
      let documents = try files.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      var folder = documents.appendingPathComponent("SQLite", isDirectory: true)
      // New files take the folder's protection. "UnlessOpen" so locking the phone cannot break a write in progress.
      let protection: [FileAttributeKey: Any] = [.protectionKey: FileProtectionType.completeUnlessOpen]
      try files.createDirectory(at: folder, withIntermediateDirectories: true, attributes: protection)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try folder.setResourceValues(values)
    }

    // iOS copies a picked file to tmp/<app>-Inbox, then expo-document-picker copies it again to Caches/DocumentPicker.
    Function("clearPickedFiles") {
      let files = FileManager.default
      let temp = files.temporaryDirectory
      for name in (try? files.contentsOfDirectory(atPath: temp.path)) ?? [] where name.hasSuffix("-Inbox") {
        try? files.removeItem(at: temp.appendingPathComponent(name))
      }
      if let caches = files.urls(for: .cachesDirectory, in: .userDomainMask).first {
        try? files.removeItem(at: caches.appendingPathComponent("DocumentPicker"))
      }
    }
  }
}
