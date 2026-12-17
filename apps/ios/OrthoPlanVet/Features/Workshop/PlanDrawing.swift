import CoreGraphics
import OrthoPlanCore
import UIKit

/// Dessin de la radiographie et des tracés, en coordonnées IMAGE (pixels), partagé par l'atelier
/// (Canvas) et la fiche PDF : ce que l'on voit à l'écran est ce qui part dans le PDF.
struct PlanDrawingOptions {
    /// Pixels écran par pixel image (sert à garder des traits d'épaisseur constante).
    var screenScale: CGFloat = 1
    var showMovedFragment = true
    var pendingPoints: [Point2D] = []
    var selectedImplant: UUID?
}

enum PlanDrawing {
    static let cyan = UIColor(red: 0.18, green: 0.77, blue: 0.84, alpha: 1)
    static let yellow = UIColor(red: 0.95, green: 0.76, blue: 0.31, alpha: 1)
    static let magenta = UIColor(red: 0.88, green: 0.35, blue: 0.72, alpha: 1)
    static let lime = UIColor(red: 0.55, green: 0.83, blue: 0.27, alpha: 1)
    static let orange = UIColor(red: 0.95, green: 0.54, blue: 0.31, alpha: 1)
    static let red = UIColor(red: 0.90, green: 0.28, blue: 0.30, alpha: 1)
    /// Bleu clair du cercle de lame (même teinte que le web, #4FD8F0).
    static let bladeCyan = UIColor(red: 0.31, green: 0.85, blue: 0.94, alpha: 1)
    /// Le cercle de lame bleu est un peu plus grand que le trait de coupe rouge.
    static let bladeGuideRatio = 1.06

    static func cg(_ p: Point2D) -> CGPoint { CGPoint(x: p.x, y: p.y) }

    static func path(_ pts: [Point2D], closed: Bool = true) -> CGPath {
        let path = CGMutablePath()
        guard let first = pts.first else { return path }
        path.move(to: cg(first))
        for p in pts.dropFirst() { path.addLine(to: cg(p)) }
        if closed { path.closeSubpath() }
        return path
    }

    static func rotation(_ t: FragmentTransform2D) -> CGAffineTransform {
        CGAffineTransform(translationX: t.pivot.x + t.translation.x, y: t.pivot.y + t.translation.y)
            .rotated(by: t.rotationDeg * .pi / 180)
            .translatedBy(x: -t.pivot.x, y: -t.pivot.y)
    }

    static func draw(in cg: CGContext, image: UIImage, item: LocalCase, catalog: ImplantCatalog?, options o: PlanDrawingOptions) {
        let rect = CGRect(x: 0, y: 0, width: item.imageWidthPx, height: item.imageHeightPx)
        let lw = 2 / max(o.screenScale, 0.0001)
        UIGraphicsPushContext(cg)
        defer { UIGraphicsPopContext() }
        image.draw(in: rect)
        cg.setLineCap(.round)
        cg.setLineJoin(.round)

        // Calibration.
        if let cal = item.calibration {
            line(cg, cal.a, cal.b, lime, lw)
            dot(cg, cal.a, lime, lw * 2.5)
            dot(cg, cal.b, lime, lw * 2.5)
        }

        // TPLO (D64, comme un planificateur) : la zone libérée par le fragment est noircie, le
        // fragment tourne autour du centre de lame, trait de coupe rouge fin, cercle de lame bleu
        // clair fin un peu plus grand, fine tige bleue du centre vers la poignée de rotation.
        let t = item.tplo
        if let r = item.tploResult, let outline = try? r.fragment(imageWidthPx: rect.width, imageHeightPx: rect.height) {
            if o.showMovedFragment {
                cg.addPath(path(outline))
                cg.setFillColor(UIColor.black.cgColor)
                cg.fillPath()
                let m = rotation(r.transform)
                cg.saveGState()
                cg.concatenate(m)
                cg.addPath(path(outline))
                cg.clip()
                image.draw(in: rect)
                cg.restoreGState()
            }
            if case let .arc(center, radiusPx, _, _) = r.cut {
                let thin = lw * 0.65
                circle(cg, center, radiusPx, red, thin)
                circle(cg, center, radiusPx * bladeGuideRatio, bladeCyan, thin * 1.3)
                let ringR = 11 * thin
                let a = (r.transform.rotationDeg - 90) * .pi / 180
                let arm = radiusPx * 1.3
                let ring = Point2D(x: center.x + arm * cos(a), y: center.y + arm * sin(a))
                let stemEnd = Point2D(x: center.x + (arm - ringR) * cos(a), y: center.y + (arm - ringR) * sin(a))
                line(cg, center, stemEnd, bladeCyan, thin)
                circle(cg, ring, ringR, bladeCyan, thin * 1.3)
                cg.setFillColor(red.cgColor)
                cg.fillEllipse(in: CGRect(x: center.x - thin * 2, y: center.y - thin * 2, width: thin * 4, height: thin * 4))
            }
        }
        if t.plateau.count == 2 { line(cg, t.plateau[0], t.plateau[1], cyan, lw) }
        if t.axis.count == 2 { line(cg, t.axis[0], t.axis[1], yellow, lw) }
        for p in t.plateau { dot(cg, p, cyan, lw * 2.5) }
        for p in t.axis { dot(cg, p, yellow, lw * 2.5) }
        if let c = t.center { dot(cg, c, magenta, lw * 3) }

        // Implants.
        if let catalog {
            let placed = item.placedImplants(catalog: catalog)
            for implant in item.implants {
                guard let shape = placed.shapes[implant.id] else { continue }
                let color = placed.collisions.contains(implant.id) ? red : (implant.id == o.selectedImplant ? yellow : cyan)
                let p = path(shape.outline)
                cg.addPath(p)
                cg.setFillColor(color.withAlphaComponent(0.25).cgColor)
                cg.fillPath()
                stroke(cg, p, color, implant.id == o.selectedImplant ? lw * 1.6 : lw)
                for d in shape.details { stroke(cg, path(d, closed: false), color.withAlphaComponent(0.8), lw * 0.6) }
                for h in shape.holes {
                    let r = CGRect(x: h.center.x - h.radiusPx, y: h.center.y - h.radiusPx, width: h.radiusPx * 2, height: h.radiusPx * 2)
                    cg.setStrokeColor(color.cgColor)
                    cg.setLineWidth(lw * 0.6)
                    cg.strokeEllipse(in: r)
                }
            }
        }

        // Points en cours de saisie (calibration).
        for p in o.pendingPoints { dot(cg, p, .white, lw * 3) }
        if o.pendingPoints.count == 2 { line(cg, o.pendingPoints[0], o.pendingPoints[1], .white, lw) }
    }

    static func line(_ cg: CGContext, _ a: Point2D, _ b: Point2D, _ color: UIColor, _ lw: CGFloat) {
        stroke(cg, path([a, b], closed: false), color, lw)
    }

    static func circle(_ cg: CGContext, _ c: Point2D, _ r: Double, _ color: UIColor, _ lw: CGFloat) {
        cg.setStrokeColor(color.cgColor)
        cg.setLineWidth(lw)
        cg.strokeEllipse(in: CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2))
    }

    static func stroke(_ cg: CGContext, _ p: CGPath, _ color: UIColor, _ lw: CGFloat) {
        cg.addPath(p)
        cg.setStrokeColor(color.cgColor)
        cg.setLineWidth(lw)
        cg.strokePath()
    }

    static func dot(_ cg: CGContext, _ p: Point2D, _ color: UIColor, _ r: CGFloat) {
        cg.setFillColor(color.cgColor)
        cg.fillEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
        cg.setStrokeColor(UIColor.black.withAlphaComponent(0.6).cgColor)
        cg.setLineWidth(r * 0.3)
        cg.strokeEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
    }

    /// Image annotée (pour le PDF et le partage), côté max `maxSide` pixels.
    static func renderAnnotated(image: UIImage, item: LocalCase, catalog: ImplantCatalog?, maxSide: CGFloat = 2000) -> UIImage {
        let k = min(1, maxSide / max(item.imageWidthPx, item.imageHeightPx, 1))
        let size = CGSize(width: item.imageWidthPx * k, height: item.imageHeightPx * k)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            ctx.cgContext.scaleBy(x: k, y: k)
            var o = PlanDrawingOptions()
            o.screenScale = k * 1.5
            draw(in: ctx.cgContext, image: image, item: item, catalog: catalog, options: o)
        }
    }
}
