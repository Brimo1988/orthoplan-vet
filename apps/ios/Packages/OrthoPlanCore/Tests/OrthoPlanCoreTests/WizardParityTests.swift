import Foundation
import XCTest
@testable import OrthoPlanCore

/// Rejoue packages/core/wizard-cases/ios-parity.json, généré par le code WEB
/// (apps/web/lib/workshop/ios-parity.test.ts) : l'iPhone doit donner les mêmes chiffres.
final class WizardParityTests: XCTestCase {
    private struct P: Decodable { let x: Double; let y: Double; var pt: Point2D { Point2D(x: x, y: y) } }

    private struct Fixture: Decodable {
        let tplo: [TploCase]
        let implants: [ImplantCase]
    }

    private struct TploCase: Decodable {
        let name: String
        let imageW: Double
        let imageH: Double
        let mmPerPx: Double?
        let plateau: [P]
        let axis: [P]
        let center: P
        let targetTpa: Double
        let bladeRadius: Double
        let expected: Expected

        struct Expected: Decodable {
            let rows: [String: Double?]
            let warnings: [String]
            let cut: Cut
            let transform: Transform
            let outlineCount: Int
            let outlineSample: [P]
        }
        struct Cut: Decodable { let center: P; let radiusPx: Double; let startDeg: Double; let endDeg: Double }
        struct Transform: Decodable { let pivot: P; let rotationDeg: Double; let translation: P }
    }

    private struct ImplantCase: Decodable {
        let name: String
        let mmPerPx: Double
        let items: [Item]
        let expected: Expected

        struct Item: Decodable {
            let id: String
            let implantId: String
            let sizeId: String
            let position: P
            let rotationDeg: Double
            let flipped: Bool
        }
        struct Expected: Decodable { let placed: [Placed]; let collisions: [[String]] }
        struct Placed: Decodable {
            let id: String
            let outlineCount: Int
            let outlineSample: [P]
            let holeCount: Int
            let hullCount: Int
        }
    }

    private func repoFile(_ rel: String) -> URL {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            if FileManager.default.fileExists(atPath: dir.appendingPathComponent("pnpm-workspace.yaml").path) {
                return dir.appendingPathComponent(rel)
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("Racine du dépôt introuvable")
        return dir
    }

    private func fixture() throws -> Fixture {
        try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: repoFile("packages/core/wizard-cases/ios-parity.json")))
    }

    /// Le fichier est arrondi à 1e-6 côté web.
    private let tol = 2e-6

    private func assertPoint(_ a: Point2D, _ b: P, _ msg: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(a.x, b.x, accuracy: tol, msg, file: file, line: line)
        XCTAssertEqual(a.y, b.y, accuracy: tol, msg, file: file, line: line)
    }

    func testTploWizardMatchesWeb() throws {
        let cases = try fixture().tplo
        XCTAssertGreaterThanOrEqual(cases.count, 5)
        for c in cases {
            let input = TploWizardInput(
                plateau: c.plateau.map(\.pt), axis: c.axis.map(\.pt), center: c.center.pt,
                targetTpaDeg: c.targetTpa, bladeRadiusMm: c.bladeRadius
            )
            let r = try TploWizard.compute(input, mmPerPx: c.mmPerPx)
            XCTAssertEqual(r.rows.map(\.key), ["tpa", "targetTpa", "rotation", "chord", "arc", "predictedTpa", "suggestedBlade"], c.name)
            for (key, expected) in c.expected.rows {
                let got = r.row(key)
                if let expected {
                    XCTAssertNotNil(got, "\(c.name) — \(key)")
                    XCTAssertEqual(got ?? .nan, expected, accuracy: tol, "\(c.name) — \(key)")
                } else {
                    XCTAssertNil(got, "\(c.name) — \(key) devrait être vide")
                }
            }
            XCTAssertEqual(r.warnings.sorted(), c.expected.warnings, c.name)

            guard case let .arc(center, radiusPx, startDeg, endDeg) = r.cut else {
                return XCTFail("\(c.name) : coupe en arc attendue")
            }
            assertPoint(center, c.expected.cut.center, c.name)
            XCTAssertEqual(radiusPx, c.expected.cut.radiusPx, accuracy: tol, c.name)
            XCTAssertEqual(startDeg, c.expected.cut.startDeg, accuracy: tol, c.name)
            XCTAssertEqual(endDeg, c.expected.cut.endDeg, accuracy: tol, c.name)

            assertPoint(r.transform.pivot, c.expected.transform.pivot, c.name)
            XCTAssertEqual(r.transform.rotationDeg, c.expected.transform.rotationDeg, accuracy: tol, c.name)
            assertPoint(r.transform.translation, c.expected.transform.translation, c.name)

            let outline = try r.fragment(imageWidthPx: c.imageW, imageHeightPx: c.imageH)
            XCTAssertEqual(outline.count, c.expected.outlineCount, c.name)
            let sample = [outline[0], outline[outline.count / 2], outline[outline.count - 1]]
            for (a, b) in zip(sample, c.expected.outlineSample) { assertPoint(a, b, c.name) }
        }
    }

    func testImplantPlacementAndCollisionsMatchWeb() throws {
        let catalog = try ImplantCatalog.decode(Data(contentsOf: repoFile("packages/implants/catalog/demo-catalog.json")))
        for c in try fixture().implants {
            var footprints: [ImplantFootprint] = []
            for (item, exp) in zip(c.items, c.expected.placed) {
                let size = try XCTUnwrap(catalog.size(implantId: item.implantId, sizeId: item.sizeId), item.sizeId)
                let pose = ImplantPose(position: item.position.pt, rotationDeg: item.rotationDeg, flipped: item.flipped)
                let placed = try placeShape(size.shape, pose: pose, mmPerPx: c.mmPerPx)
                XCTAssertEqual(placed.outline.count, exp.outlineCount, "\(c.name) — \(item.id)")
                XCTAssertEqual(placed.holes.count, exp.holeCount, "\(c.name) — \(item.id)")
                // Le catalogue JSON arrondit les formes : tolérance au centième de pixel.
                for (a, b) in zip([placed.outline[0], placed.outline[placed.outline.count - 1]], exp.outlineSample) {
                    XCTAssertEqual(a.x, b.x, accuracy: 0.01, "\(c.name) — \(item.id)")
                    XCTAssertEqual(a.y, b.y, accuracy: 0.01, "\(c.name) — \(item.id)")
                }
                let hull = convexHull(placed.outline)
                XCTAssertEqual(hull.count, exp.hullCount, "\(c.name) — \(item.id)")
                footprints.append(ImplantFootprint(id: item.id, hull: hull))
            }
            XCTAssertEqual(findCollisions(footprints), c.expected.collisions, c.name)
        }
    }

    func testWizardInputSteps() {
        var input = TploWizardInput()
        XCTAssertEqual(input.nextStep, .plateau)
        input.addPoint(Point2D(x: 0, y: 0)); input.addPoint(Point2D(x: 10, y: 2))
        XCTAssertEqual(input.nextStep, .axis)
        input.addPoint(Point2D(x: 5, y: 1)); input.addPoint(Point2D(x: 3, y: 60))
        XCTAssertEqual(input.nextStep, .center)
        input.addPoint(Point2D(x: 5, y: 3))
        XCTAssertTrue(input.isComplete)
        input.addPoint(Point2D(x: 99, y: 99))
        XCTAssertEqual(input.center, Point2D(x: 5, y: 3))
        input.undo()
        XCTAssertEqual(input.nextStep, .center)
        input.undo()
        XCTAssertEqual(input.axis.count, 1)
    }

    func testPickSizeAndSweep() {
        XCTAssertEqual(pickSize(GenericSizes.tploBladeMm, 14.2, mode: .up), 15)
        XCTAssertEqual(pickSize(GenericSizes.tploBladeMm, 15, mode: .up), 15)
        XCTAssertNil(pickSize(GenericSizes.tploBladeMm, 40, mode: .up))
        XCTAssertEqual(pickSize(GenericSizes.ttaCageMm, 7.0), 7.5)
        XCTAssertEqual(arcSweepDeg(170, -170), 20, accuracy: 1e-12)
        XCTAssertEqual(arcSweepDeg(10, 10), 360)
    }

    func testTploCompensatesEminenceAndEnlargesShortBlade() throws {
        // Centre décentré sous l'éminence : le TPA postopératoire atteint quand même la cible.
        let input = TploWizardInput(
            plateau: [Point2D(x: 400, y: 300), Point2D(x: 600, y: 340)],
            axis: [Point2D(x: 500, y: 280), Point2D(x: 500, y: 900)],
            center: Point2D(x: 470, y: 360),
            targetTpaDeg: 5,
            bladeRadiusMm: 12
        )
        let r = try TploWizard.compute(input, mmPerPx: 0.25)
        XCTAssertTrue(r.plan.eminenceCompensated)
        XCTAssertEqual(r.plan.predictedTpaDeg, 5, accuracy: 1e-6)
        XCTAssertFalse(r.warnings.contains("tploOffCenter"))
        XCTAssertTrue(r.warnings.contains("bladeEnlarged"))
        guard case let .arc(_, radiusPx, _, _) = r.cut else { return XCTFail("coupe en arc attendue") }
        let reach = max(
            max(distancePx(input.center!, input.plateau[0]), distancePx(input.center!, input.plateau[1])) * 1.1,
            distancePx(input.plateau[0], input.plateau[1])
        )
        XCTAssertEqual(radiusPx, reach, accuracy: 1e-9)
    }

    func testTploTapOrderDoesNotMatter() throws {
        let cranial = Point2D(x: 400, y: 300), caudal = Point2D(x: 600, y: 340)
        let eminence = Point2D(x: 500, y: 280), talus = Point2D(x: 500, y: 900)
        let center = Point2D(x: 470, y: 360)
        let ref = try TploWizard.compute(
            TploWizardInput(plateau: [cranial, caudal], axis: [eminence, talus], center: center, targetTpaDeg: 5, bladeRadiusMm: 0),
            mmPerPx: 0.25
        )
        for (plateau, axis) in [([caudal, cranial], [eminence, talus]), ([cranial, caudal], [talus, eminence]), ([caudal, cranial], [talus, eminence])] {
            let r = try TploWizard.compute(
                TploWizardInput(plateau: plateau, axis: axis, center: center, targetTpaDeg: 5, bladeRadiusMm: 0),
                mmPerPx: 0.25
            )
            XCTAssertEqual(r.plan.tpaDeg, ref.plan.tpaDeg, accuracy: 1e-9)
            XCTAssertEqual(r.plan.rotationDeg, ref.plan.rotationDeg, accuracy: 1e-9)
            XCTAssertEqual(r.plan.predictedTpaDeg, 5, accuracy: 1e-6)
        }
        XCTAssertGreaterThan(ref.plan.tpaDeg, 0)
    }

    func testTploBladeCappedToTibialHead() throws {
        let plateau = [Point2D(x: 450, y: 300), Point2D(x: 540, y: 340)]
        let center = Point2D(x: 500, y: 330)
        let r = try TploWizard.compute(
            TploWizardInput(plateau: plateau, axis: [Point2D(x: 500, y: 310), Point2D(x: 490, y: 950)], center: center, targetTpaDeg: 5, bladeRadiusMm: 0),
            mmPerPx: 0.015
        )
        XCTAssertTrue(r.warnings.contains("bladeCapped"))
        XCTAssertLessThan(TploWizard.arcRadiusPx(mmPerPx: 0.015, center: center, plateau: plateau), 160)
    }
}
