// What PDFKit, and so the iPhone, reads from PDFs: writes <name>.words.json to the current folder, in the shape of PdfResult.
// It prints counts, never text. Needs a Mac; .github/workflows/pdfkit.yml runs it on the fixtures:
//   swiftc -parse-as-library modules/pdf-text/ios/PdfWords.swift scripts/pdfkit-words.swift -o pdfkit-words && ./pdfkit-words tests/fixtures/*.pdf
import Foundation
import PDFKit

@main
struct Main {
  static func main() throws {
    for path in CommandLine.arguments.dropFirst() {
      let name = URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent
      // The password of the locked fixture, from scripts/make-fixtures.py.
      guard let document = PDFDocument(url: URL(fileURLWithPath: path)), !document.isLocked || document.unlock(withPassword: "TEST1234") else {
        print("\(name): skipped, could not be opened")
        continue
      }
      let started = Date()
      let words = PdfWords.words(in: document)
      print("\(name): \(words.count) words in \(Int(Date().timeIntervalSince(started) * 1000)) ms")
      for index in 0..<document.pageCount {
        guard let page = document.page(at: index) else { continue }
        // Different numbers here mean that page.string and selection(for:) do not count alike.
        print("  page \(index + 1): string \(page.string?.utf16.count ?? -1), characters \(page.numberOfCharacters), used \(PdfWords.text(of: page)?.utf16.count ?? -1)")
      }
      let json = try JSONSerialization.data(withJSONObject: ["status": "ok", "words": words], options: [.sortedKeys])
      try json.write(to: URL(fileURLWithPath: "\(name).words.json"))
    }
  }
}
