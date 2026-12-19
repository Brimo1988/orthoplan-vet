import Foundation
import XCTest
@testable import OrthoPlanCore

final class CaseStoreTests: XCTestCase {
    private var dir: URL!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("opv-tests-\(UUID().uuidString)")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: dir)
    }

    private func sampleCase() -> LocalCase {
        var c = LocalCase(title: "Rupture LCCr — grasset gauche", patientName: "Rex", weightKg: 32.5, now: Date(timeIntervalSince1970: 1_000))
        c.imageWidthPx = 1000
        c.imageHeightPx = 1000
        c.calibration = LocalCalibration(a: Point2D(x: 0, y: 0), b: Point2D(x: 100, y: 0), knownLengthMm: 25)
        c.tplo = TploWizardInput(
            plateau: [Point2D(x: 420, y: 260), Point2D(x: 520, y: 307)],
            axis: [Point2D(x: 470, y: 280), Point2D(x: 430, y: 880)],
            center: Point2D(x: 470, y: 290)
        )
        return c
    }

    func testSaveListLoadDelete() throws {
        let store = try CaseStore(root: dir)
        XCTAssertTrue(store.list().isEmpty)
        let a = try store.save(sampleCase(), now: Date(timeIntervalSince1970: 2_000))
        var b = LocalCase(title: "Fracture tibia", now: Date(timeIntervalSince1970: 1_500))
        b = try store.save(b, now: Date(timeIntervalSince1970: 3_000))
        XCTAssertEqual(store.list().map(\.id), [b.id, a.id])
        let loaded = try store.load(a.id)
        XCTAssertEqual(loaded, a)
        XCTAssertEqual(loaded.mmPerPx ?? 0, 0.25, accuracy: 1e-12)
        XCTAssertEqual(loaded.tploResult?.row("suggestedBlade"), 30)

        let name = try store.storeImage(Data([1, 2, 3]), for: a.id, fileExtension: "png")
        XCTAssertEqual(name, "radiographie.png")
        var withImage = loaded
        withImage.imageFile = name
        try store.save(withImage)
        XCTAssertEqual(try Data(contentsOf: XCTUnwrap(store.imageURL(for: withImage))), Data([1, 2, 3]))

        try store.delete(a.id)
        XCTAssertEqual(store.list().map(\.id), [b.id])
        XCTAssertThrowsError(try store.load(a.id))
    }

    func testSyncQueue() throws {
        let store = try CaseStore(root: dir)
        let a = try store.save(sampleCase())
        XCTAssertEqual(store.pendingSync().map(\.id), [a.id])
        try store.markSynced(a.id)
        XCTAssertTrue(store.pendingSync().isEmpty)
        XCTAssertEqual(try store.load(a.id).updatedAt, a.updatedAt)
        try store.save(try store.load(a.id))
        XCTAssertEqual(store.pendingSync().count, 1)
    }

    func testIgnoresCorruptFolders() throws {
        let store = try CaseStore(root: dir)
        let bad = dir.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: bad, withIntermediateDirectories: true)
        try Data("pas du json".utf8).write(to: bad.appendingPathComponent("case.json"))
        try store.save(sampleCase())
        XCTAssertEqual(store.list().count, 1)
    }

    func testReportHasDisclaimerAndTploRows() throws {
        var c = sampleCase()
        let catalog = try ImplantCatalog.decode(Data(contentsOf: catalogURL()))
        let plate = try XCTUnwrap(catalog.implant(id: "gen-tplo-27"))
        let screw = try XCTUnwrap(catalog.implant(id: "gen-cort-35"))
        c.implants = [
            LocalImplant(implantId: plate.id, sizeId: plate.sizes[0].id, name: plate.name, sizeLabel: plate.sizes[0].label,
                         pose: ImplantPose(position: Point2D(x: 500, y: 400), rotationDeg: 80)),
            LocalImplant(implantId: screw.id, sizeId: screw.sizes[1].id, name: screw.name, sizeLabel: screw.sizes[1].label,
                         pose: ImplantPose(position: Point2D(x: 505, y: 420), rotationDeg: -10, flipped: true)),
        ]
        let report = PlanReport(case: c, catalog: catalog, generatedAt: Date(timeIntervalSince1970: 0))
        let tplo = try XCTUnwrap(report.sections.first { $0.title == "TPLO" })
        XCTAssertEqual(tplo.lines.first?.label, "Angle du plateau tibial (TPA)")
        XCTAssertEqual(tplo.lines.first?.value, "21,4°")
        XCTAssertEqual(tplo.lines.last?.value, "30,0\u{00a0}mm")
        let implants = try XCTUnwrap(report.sections.first { $0.title == "Implants (génériques)" })
        XCTAssertTrue(implants.lines.allSatisfy { $0.value.hasSuffix("chevauchement") })
        XCTAssertTrue(report.plainText.hasSuffix(PlanReport.disclaimer))
        XCTAssertTrue(report.warnings.contains(PlanReport.implantDisclaimer))
        XCTAssertFalse(report.plainText.contains("@"))
    }

    func testUncalibratedReport() {
        var c = LocalCase(title: "")
        c.tplo = sampleCase().tplo
        let report = PlanReport(case: c, catalog: nil)
        XCTAssertEqual(report.title, "Planification")
        XCTAssertEqual(report.sections.first { $0.title == "Calibration" }?.lines.first?.value, "Non calibrée")
        XCTAssertTrue(report.warnings.contains(PlanReport.warningLabels["noCalibrationChord"]!))
        XCTAssertEqual(report.sections.first { $0.title == "TPLO" }?.lines.first { $0.label == "Longueur d'arc" }?.value, "—")
    }

    private func catalogURL() -> URL {
        var d = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while d.path != "/" {
            if FileManager.default.fileExists(atPath: d.appendingPathComponent("pnpm-workspace.yaml").path) {
                return d.appendingPathComponent("packages/implants/catalog/demo-catalog.json")
            }
            d = d.deletingLastPathComponent()
        }
        return d
    }
}
