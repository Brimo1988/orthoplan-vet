import OrthoPlanCore
import UIKit

/// Fiche PDF (A4) : titre, image annotée, sections, alertes. L'avertissement clinique est
/// imprimé en pied de CHAQUE page.
enum PlanPDF {
    static let page = CGRect(x: 0, y: 0, width: 595.2, height: 841.8)
    static let margin: CGFloat = 40

    static func data(report: PlanReport, image: UIImage?) -> Data {
        let renderer = UIGraphicsPDFRenderer(bounds: page)
        return renderer.pdfData { ctx in
            let width = page.width - 2 * margin
            let footerHeight = height(of: footer(report), width: width) + 16
            var y = margin

            func newPage() {
                ctx.beginPage()
                let f = footer(report)
                let h = height(of: f, width: width)
                f.draw(with: CGRect(x: margin, y: page.height - margin - h, width: width, height: h), options: .usesLineFragmentOrigin, context: nil)
                y = margin
            }
            func ensure(_ h: CGFloat) { if y + h > page.height - margin - footerHeight { newPage() } }
            func text(_ s: NSAttributedString, indent: CGFloat = 0) {
                let h = height(of: s, width: width - indent)
                ensure(h)
                s.draw(with: CGRect(x: margin + indent, y: y, width: width - indent, height: h), options: .usesLineFragmentOrigin, context: nil)
                y += h + 4
            }

            newPage()
            text(attr(report.title, .systemFont(ofSize: 20, weight: .semibold)))
            text(attr("OrthoPlan Vet — fiche de planification préopératoire", .systemFont(ofSize: 10), .darkGray))
            y += 6

            if let image {
                let maxH: CGFloat = 340
                let k = min(width / image.size.width, maxH / image.size.height)
                let size = CGSize(width: image.size.width * k, height: image.size.height * k)
                ensure(size.height)
                image.draw(in: CGRect(x: margin + (width - size.width) / 2, y: y, width: size.width, height: size.height))
                y += size.height + 12
            }

            for section in report.sections {
                ensure(40)
                text(attr(section.title, .systemFont(ofSize: 13, weight: .semibold)))
                for line in section.lines {
                    let s = NSMutableAttributedString()
                    if !line.label.isEmpty { s.append(attr(line.label + " : ", .systemFont(ofSize: 11), .darkGray)) }
                    s.append(attr(line.value, .monospacedDigitSystemFont(ofSize: 11, weight: .medium)))
                    text(s, indent: 8)
                }
                y += 6
            }
            if !report.warnings.isEmpty {
                text(attr("Alertes", .systemFont(ofSize: 13, weight: .semibold)))
                for w in report.warnings { text(attr("• " + w, .systemFont(ofSize: 10), .brown), indent: 8) }
            }
        }
    }

    static func write(report: PlanReport, image: UIImage?, title: String) -> URL? {
        let safe = title.components(separatedBy: CharacterSet.alphanumerics.inverted.subtracting(.whitespaces)).joined()
            .trimmingCharacters(in: .whitespaces)
        let name = "Planification \(safe.isEmpty ? "OrthoPlan" : String(safe.prefix(60))).pdf"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            try data(report: report, image: image).write(to: url, options: .atomic)
            return url
        } catch {
            return nil
        }
    }

    private static func footer(_ report: PlanReport) -> NSAttributedString {
        attr(report.disclaimer, .italicSystemFont(ofSize: 8.5), .darkGray)
    }

    private static func attr(_ s: String, _ font: UIFont, _ color: UIColor = .black) -> NSAttributedString {
        NSAttributedString(string: s, attributes: [.font: font, .foregroundColor: color])
    }

    private static func height(of s: NSAttributedString, width: CGFloat) -> CGFloat {
        ceil(s.boundingRect(with: CGSize(width: width, height: .greatestFiniteMagnitude), options: .usesLineFragmentOrigin, context: nil).height)
    }
}
