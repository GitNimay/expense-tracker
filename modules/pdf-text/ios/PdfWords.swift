import Foundation
import PDFKit

// No Expo here, so scripts/pdfkit-words.swift can run the same code on a Mac.
enum PdfWords {
  /// Every word with its box in points, from the top left of the page as the reader sees it.
  static func words(in document: PDFDocument) -> [[String: Any]] {
    var words: [[String: Any]] = []
    for index in 0..<document.pageCount {
      autoreleasepool {
        if let page = document.page(at: index) {
          words.append(contentsOf: self.words(on: page, index: index))
        }
      }
    }
    return words
  }

  /// The page's text, counted the way selection(for:) counts: `page.string` can be longer than the page's own character count.
  static func text(of page: PDFPage) -> String? {
    let count = page.numberOfCharacters
    if let text = page.string, text.utf16.count == count { return text }
    if count > 0, let text = page.selection(for: NSRange(location: 0, length: count))?.string, text.utf16.count == count { return text }
    return page.string
  }

  private static func words(on page: PDFPage, index: Int) -> [[String: Any]] {
    guard let text = Self.text(of: page), let wordPattern = try? NSRegularExpression(pattern: "\\S+") else {
      return []
    }
    let box = page.bounds(for: .cropBox)
    let count = page.numberOfCharacters

    return wordPattern.matches(in: text, range: NSRange(location: 0, length: text.utf16.count)).flatMap { match -> [[String: Any]] in
      // selection(for:) raises an exception for a range past the last character, so a word that runs over it is cut there.
      guard match.range.location < count else { return [] }
      let range = NSRange(location: match.range.location, length: min(match.range.length, count - match.range.location))
      guard let selection = page.selection(for: range) else { return [] }
      // A line break can be missing from the text. Without this, the last word of one line and the first of the next share one tall box.
      let lines = selection.selectionsByLine()
      return (lines.count > 1 ? lines : [selection]).flatMap { Self.words(in: $0, on: page, box: box, index: index) }
    }
  }

  private static func words(in selection: PDFSelection, on page: PDFPage, box: CGRect, index: Int) -> [[String: Any]] {
    // characterBounds(at:) is known to be wrong on iOS 18; the selection's bounds are not.
    let r = selection.bounds(for: page)
    // Text and position both come from the selection, so they always belong together, even if the text above was out of step.
    guard let string = selection.string, !r.isNull, !r.isInfinite else { return [] }
    // Page space is unrotated with a bottom-left origin.
    let sideways = page.rotation % 180 != 0
    let x: CGFloat
    let y: CGFloat
    switch page.rotation {
    case 90: (x, y) = (r.minY - box.minY, r.minX - box.minX)
    case 180: (x, y) = (box.maxX - r.maxX, r.minY - box.minY)
    case 270: (x, y) = (box.maxY - r.maxY, box.maxX - r.maxX)
    default: (x, y) = (r.minX - box.minX, box.maxY - r.maxY)
    }
    let width = Double(sideways ? r.height : r.width)
    let height = Double(sideways ? r.width : r.height)
    // Out of step, a selection can hold the end of one word and the start of the next: share the box out per character.
    let whole = string.trimmingCharacters(in: .whitespacesAndNewlines) as NSString
    guard whole.length > 0, let wordPattern = try? NSRegularExpression(pattern: "\\S+") else { return [] }
    let per = width / Double(whole.length)
    return wordPattern.matches(in: whole as String, range: NSRange(location: 0, length: whole.length)).map { match in
      [
        "text": whole.substring(with: match.range),
        "page": index,
        "x": Double(x) + Double(match.range.location) * per,
        "y": Double(y),
        "w": Double(match.range.length) * per,
        "h": height
      ]
    }
  }
}
