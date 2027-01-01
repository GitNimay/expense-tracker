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
      var words: [[String: Any]] = []
      for index in 0..<document.pageCount {
        autoreleasepool {
          if let page = document.page(at: index) {
            words.append(contentsOf: Self.words(on: page, index: index))
          }
        }
      }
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

  private static func words(on page: PDFPage, index: Int) -> [[String: Any]] {
    guard let text = page.string, let wordPattern = try? NSRegularExpression(pattern: "\\S+") else {
      return []
    }
    let box = page.bounds(for: .cropBox)
    let all = NSRange(location: 0, length: (text as NSString).length)

    return wordPattern.matches(in: text, range: all).compactMap { match -> [String: Any]? in
      // selection(for:) raises an exception for a range past the last character.
      guard NSMaxRange(match.range) <= page.numberOfCharacters,
        let selection = page.selection(for: match.range),
        // Text and position both come from the selection, so they always belong together.
        let word = selection.string?.trimmingCharacters(in: .whitespacesAndNewlines), !word.isEmpty
      else {
        return nil
      }
      // characterBounds(at:) is known to be wrong on iOS 18; the selection's bounds are not.
      let r = selection.bounds(for: page)
      // Page space is unrotated with a bottom-left origin. Return what the reader sees, from the top left.
      let sideways = page.rotation % 180 != 0
      let x: CGFloat
      let y: CGFloat
      switch page.rotation {
      case 90: (x, y) = (r.minY - box.minY, r.minX - box.minX)
      case 180: (x, y) = (box.maxX - r.maxX, r.minY - box.minY)
      case 270: (x, y) = (box.maxY - r.maxY, box.maxX - r.maxX)
      default: (x, y) = (r.minX - box.minX, box.maxY - r.maxY)
      }
      return [
        "text": word,
        "page": index,
        "x": Double(x),
        "y": Double(y),
        "w": Double(sideways ? r.height : r.width),
        "h": Double(sideways ? r.width : r.height)
      ]
    }
  }
}
