import XCTest
@testable import OrthoPlanCore

/// Le catalogue d'implants est GÉNÉRÉ côté TypeScript (packages/implants) : on vérifie que Swift
/// le lit tel quel et qu'il reste générique.
final class ImplantCatalogTests: XCTestCase {
    private var catalogURL: URL {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            if FileManager.default.fileExists(atPath: dir.appendingPathComponent("pnpm-workspace.yaml").path) {
                return dir.appendingPathComponent("packages/implants/catalog/demo-catalog.json")
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("Racine du dépôt introuvable depuis \(#filePath)")
        return dir
    }

    private func load() throws -> ImplantCatalog {
        try ImplantCatalog.decode(Data(contentsOf: catalogURL))
    }

    func testDecodesGeneratedCatalog() throws {
        let catalog = try load()
        XCTAssertEqual(catalog.version, 1)
        XCTAssertGreaterThanOrEqual(catalog.implants.count, 30)
        XCTAssertEqual(Set(catalog.implants.map(\.id)).count, catalog.implants.count)
        for implant in catalog.implants {
            XCTAssertEqual(implant.manufacturer, "Générique OrthoPlan", implant.id)
            XCTAssertEqual(implant.source, "demo", implant.id)
            XCTAssertFalse(implant.sizes.isEmpty, implant.id)
            for size in implant.sizes {
                XCTAssertGreaterThanOrEqual(size.shape.outline.count, 3, size.id)
                XCTAssertGreaterThan(size.shape.bounds.width, 0, size.id)
            }
        }
    }

    func testShapesAreAtScale() throws {
        let plates = try load().implants.filter { $0.type == .plate }
        XCTAssertFalse(plates.isEmpty)
        for size in plates.flatMap(\.sizes) {
            XCTAssertEqual(size.shape.bounds.width, size.dimensions.lengthMm ?? 0, accuracy: 0.01, size.id)
            XCTAssertEqual(size.shape.bounds.height, size.dimensions.widthMm ?? 0, accuracy: 0.01, size.id)
        }
    }

    func testFilterIgnoresCaseAndAccents() throws {
        let catalog = try load()
        let screws = catalog.filtered(type: .screw)
        XCTAssertFalse(screws.isEmpty)
        XCTAssertTrue(screws.allSatisfy { $0.type == .screw })
        XCTAssertFalse(catalog.filtered(text: "SPONGIEUSE").isEmpty)
        XCTAssertFalse(catalog.filtered(text: "cupule cimentee").isEmpty)
        XCTAssertTrue(catalog.filtered(text: "zzz-introuvable").isEmpty)
        XCTAssertEqual(catalog.filtered().count, catalog.implants.count)
    }

    func testRejectsUnknownVersion() {
        let json = #"{"version": 2, "implants": []}"#.data(using: .utf8)!
        XCTAssertThrowsError(try ImplantCatalog.decode(json)) { error in
            XCTAssertEqual(error as? ImplantCatalogError, .unsupportedVersion(2))
        }
    }
}
