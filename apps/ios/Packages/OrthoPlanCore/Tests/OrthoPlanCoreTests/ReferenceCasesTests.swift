import Foundation
import XCTest
@testable import OrthoPlanCore

/// Rejoue les cas de référence partagés avec TypeScript (packages/core/reference-cases/*.json).
/// Même format, même comparateur que packages/core/src/reference-cases.test.ts.
final class ReferenceCasesTests: XCTestCase {
    private struct UnknownFunction: Error { let name: String }

    /// Racine du dépôt : premier dossier parent contenant `pnpm-workspace.yaml`.
    private func repoRoot() -> URL {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            if FileManager.default.fileExists(atPath: dir.appendingPathComponent("pnpm-workspace.yaml").path) {
                return dir
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("Racine du dépôt introuvable depuis \(#filePath)")
        return dir
    }

    // MARK: - Lecture des entrées JSON

    private func num(_ v: Any?) -> Double { (v as? NSNumber)?.doubleValue ?? .nan }
    private func optNum(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }

    private func pt(_ v: Any?) -> Point2D {
        let d = v as? [String: Any] ?? [:]
        return Point2D(x: num(d["x"]), y: num(d["y"]))
    }

    private func pts(_ v: Any?) -> [Point2D] { (v as? [Any] ?? []).map { pt($0) } }

    private func line(_ v: Any?) -> Line2D {
        let a = v as? [Any] ?? []
        return Line2D(pt(a.first), pt(a.count > 1 ? a[1] : nil))
    }

    private func fragment(_ v: Any?) -> FragmentTransform2D {
        let d = v as? [String: Any] ?? [:]
        return FragmentTransform2D(pivot: pt(d["pivot"]), rotationDeg: num(d["rotationDeg"]), translation: pt(d["translation"]))
    }

    private func flatten(_ obj: [String: Any], prefix: String = "") -> [String: Double] {
        var out: [String: Double] = [:]
        for (k, v) in obj {
            if let sub = v as? [String: Any] {
                out.merge(flatten(sub, prefix: "\(prefix)\(k)."), uniquingKeysWith: { a, _ in a })
            } else if let n = v as? NSNumber {
                out["\(prefix)\(k)"] = n.doubleValue
            }
        }
        return out
    }

    private func flat(_ p: Point2D, _ key: String) -> [String: Double] {
        ["\(key).x": p.x, "\(key).y": p.y]
    }

    // MARK: - Répartiteur (mêmes noms de fonctions que TypeScript)

    private func run(_ fn: String, _ i: [String: Any]) throws -> [String: Double]? {
        switch fn {
        case "distancePx":
            return ["px": distancePx(pt(i["a"]), pt(i["b"]))]
        case "distanceMm":
            let mm = try distanceMm(pt(i["a"]), pt(i["b"]), mmPerPx: num(i["mmPerPx"]))
            return ["mm": mm]
        case "calibrateLine":
            let c = try calibrateLine(pt(i["a"]), pt(i["b"]), knownLengthMm: num(i["knownLengthMm"]))
            return ["mmPerPx": c.mmPerPx]
        case "calibrateSphere":
            let c = try calibrateSphere(edgePoints: pts(i["points"]), diameterMm: num(i["diameterMm"]))
            return ["mmPerPx": c.calibration.mmPerPx, "radiusPx": c.radiusPx].merging(flat(c.center, "center")) { a, _ in a }
        case "angle3Deg":
            let deg = try angle3Deg(pt(i["a"]), vertex: pt(i["vertex"]), pt(i["c"]))
            return ["deg": deg]
        case "signedAngleDeg":
            let deg = try signedAngleDeg(from: pt(i["from"]), to: pt(i["to"]))
            return ["deg": deg]
        case "angleBetweenLinesDeg":
            let deg = try angleBetweenLinesDeg(line(i["line1"]), line(i["line2"]))
            return ["deg": deg]
        case "angleBetweenSegmentsDeg":
            let deg = try angleBetweenSegmentsDeg(line(i["line1"]), line(i["line2"]))
            return ["deg": deg]
        case "polygonAreaPx2":
            let a = try polygonAreaPx2(pts(i["points"]))
            return ["px2": a]
        case "polygonAreaMm2":
            let a = try polygonAreaMm2(pts(i["points"]), mmPerPx: num(i["mmPerPx"]))
            return ["mm2": a]
        case "circleFrom3Points":
            let c = try circleFrom3Points(pt(i["a"]), pt(i["b"]), pt(i["c"]))
            return ["radiusPx": c.radiusPx].merging(flat(c.center, "center")) { a, _ in a }
        case "fitCircle":
            let c = try fitCircle(pts(i["points"]))
            return ["radiusPx": c.radiusPx, "rmsResidualPx": c.rmsResidualPx].merging(flat(c.center, "center")) { a, _ in a }
        case "lineIntersection":
            guard let hit = try lineIntersection(line(i["line1"]), line(i["line2"])) else { return nil }
            return flat(hit.point, "point")
        case "applyFragmentTransform":
            return flat(applyFragmentTransform(fragment(i["transform"]), pt(i["point"])), "point")
        case "applyInverseFragmentTransform":
            let inv = try invert(fragmentMatrix(fragment(i["transform"])))
            return flat(applyToPoint(inv, pt(i["point"])), "point")
        case "cora":
            guard let r = try cora(proximalAxis: line(i["proximalAxis"]), distalAxis: line(i["distalAxis"])) else { return nil }
            return ["angulationDeg": r.angulationDeg, "signedAngulationDeg": r.signedAngulationDeg]
                .merging(flat(r.point, "point")) { a, _ in a }
        case "tibialPlateauAngleDeg":
            let deg = try tibialPlateauAngleDeg(tibialPlateau: line(i["tibialPlateau"]), mechanicalAxis: line(i["mechanicalAxis"]))
            return ["deg": deg]
        case "planTploRotation":
            let p = try planTploRotation(TploPlanInput(
                tibialPlateau: line(i["tibialPlateau"]),
                mechanicalAxis: line(i["mechanicalAxis"]),
                osteotomyCenter: pt(i["osteotomyCenter"]),
                targetTpaDeg: optNum(i["targetTpaDeg"]),
                bladeRadiusMm: optNum(i["bladeRadiusMm"])
            ))
            var r: [String: Double] = [
                "tpaDeg": p.tpaDeg,
                "rotationDeg": p.rotationDeg,
                "resultingTpaDeg": p.resultingTpaDeg,
                "predictedTpaDeg": p.predictedTpaDeg,
            ]
            if let c = p.chordMm { r["chordMm"] = c }
            if let a = p.arcMm { r["arcMm"] = a }
            return r
        case "rotationChordMm":
            let mm = try rotationChordMm(rotationDeg: num(i["rotationDeg"]), radiusMm: num(i["radiusMm"]))
            return ["mm": mm]
        default:
            throw UnknownFunction(name: fn)
        }
    }

    // MARK: - Test

    func testAllSharedReferenceCases() throws {
        let dir = repoRoot().appendingPathComponent("packages/core/reference-cases")
        let files = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
        XCTAssertGreaterThanOrEqual(files.count, 6)

        var count = 0
        for file in files {
            let root = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any] ?? [:]
            for case let c as [String: Any] in root["cases"] as? [Any] ?? [] {
                count += 1
                let label = "\(file.lastPathComponent) › \(c["name"] as? String ?? "?")"
                let fn = c["fn"] as? String ?? ""
                let input = c["input"] as? [String: Any] ?? [:]
                let tol = num(c["tolerance"])
                let expected = c["expected"]

                if let e = expected as? [String: Any], let code = e["error"] as? String {
                    do {
                        _ = try run(fn, input)
                        XCTFail("\(label) : erreur \(code) attendue")
                    } catch let err as GeometryError {
                        XCTAssertEqual(err.code, code, label)
                    } catch {
                        XCTFail("\(label) : \(error)")
                    }
                    continue
                }

                let actual: [String: Double]?
                do {
                    actual = try run(fn, input)
                } catch {
                    XCTFail("\(label) : erreur inattendue \(error)")
                    continue
                }
                guard let exp = expected as? [String: Any] else {
                    XCTAssertNil(actual, label) // attendu : null
                    continue
                }
                guard let values = actual else {
                    XCTFail("\(label) : résultat nul inattendu")
                    continue
                }
                for (key, value) in flatten(exp) {
                    guard let a = values[key] else {
                        XCTFail("\(label) : clé \(key) absente")
                        continue
                    }
                    XCTAssertLessThanOrEqual(abs(a - value), tol, "\(label) : \(key) = \(a), attendu \(value)")
                }
            }
        }
        XCTAssertGreaterThanOrEqual(count, 70)
    }
}

/// Propriétés vérifiées en Swift en plus des cas partagés.
final class GeometryPropertyTests: XCTestCase {
    func testInverseRoundTrip() throws {
        let t = FragmentTransform2D(pivot: Point2D(x: 512, y: 384), rotationDeg: 37.25, translation: Point2D(x: -12, y: 8.5))
        let m = fragmentMatrix(t)
        let inv = try invert(m)
        let p = Point2D(x: 1234.5, y: 678.25)
        let back = applyToPoint(inv, applyToPoint(m, p))
        XCTAssertEqual(back.x, p.x, accuracy: 1e-9)
        XCTAssertEqual(back.y, p.y, accuracy: 1e-9)
        XCTAssertEqual(rotationDegOf(m), 37.25, accuracy: 1e-9)
    }

    func testExactQuarterTurns() {
        XCTAssertEqual(rotationAbout(Point2D(x: 0, y: 0), deg: 90), Affine2D(a: 0, b: 1, c: -1, d: 0, e: 0, f: 0))
        XCTAssertEqual(applyToPoint(rotationAbout(Point2D(x: 0, y: 0), deg: -90), Point2D(x: 1, y: 0)), Point2D(x: 0, y: -1))
    }

    func testTploCenteredOnEminencePredictsTarget() throws {
        let t = tan(degToRad(30))
        let plan = try planTploRotation(TploPlanInput(
            tibialPlateau: Line2D(Point2D(x: -50, y: 0), Point2D(x: 50, y: 100 * t)),
            mechanicalAxis: Line2D(Point2D(x: 0, y: 0), Point2D(x: 0, y: 1000)),
            osteotomyCenter: Point2D(x: 0, y: 0),
            bladeRadiusMm: 24
        ))
        XCTAssertEqual(plan.targetTpaDeg, 5)
        XCTAssertEqual(plan.predictedTpaDeg, 5, accuracy: 1e-9)
        XCTAssertEqual(plan.rotationDeg, -25, accuracy: 1e-9)
    }

    func testErrorCodesMatchTypeScript() {
        XCTAssertEqual(GeometryError.degenerate("x").code, "DEGENERATE")
        XCTAssertEqual(GeometryError.invalidInput("x").code, "INVALID_INPUT")
        XCTAssertThrowsError(try pxToMm(1, mmPerPx: 0))
        XCTAssertThrowsError(try mmToPx(1, mmPerPx: -1))
        XCTAssertEqual(normalizeDeg180(-180), 180)
        XCTAssertEqual(normalizeDeg180(190), -170)
    }
}
