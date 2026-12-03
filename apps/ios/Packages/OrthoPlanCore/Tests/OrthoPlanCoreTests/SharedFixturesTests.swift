import XCTest
@testable import OrthoPlanCore

/// Lit les fixtures partagées avec TypeScript (packages/plan-schema/fixtures).
final class SharedFixturesTests: XCTestCase {
    private var repoRoot: URL {
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // OrthoPlanCoreTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // OrthoPlanCore
            .deletingLastPathComponent() // Packages
            .deletingLastPathComponent() // ios
            .deletingLastPathComponent() // apps
    }

    func testDecodesEveryValidFixture() throws {
        let dir = repoRoot.appendingPathComponent("packages/plan-schema/fixtures/valid")
        let files = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
        XCTAssertFalse(files.isEmpty)
        for file in files {
            let plan = try Plan.decode(Data(contentsOf: file))
            XCTAssertEqual(plan.schemaVersion, "1.0.0", file.lastPathComponent)
            // Aller-retour sans perte du nombre d'objets.
            let again = try Plan.decode(JSONEncoder().encode(plan))
            XCTAssertEqual(again, plan, file.lastPathComponent)
        }
    }

    func testRejectsWrongSchemaVersion() throws {
        let file = repoRoot.appendingPathComponent("packages/plan-schema/fixtures/invalid/wrong-version.json")
        XCTAssertThrowsError(try Plan.decode(Data(contentsOf: file)))
    }
}

final class ToleranceTests: XCTestCase {
    func testRoundingMatchesTypeScript() {
        XCTAssertEqual(roundForDisplay(12.34), 12.3)
        XCTAssertEqual(roundForDisplay(12.35), 12.4, accuracy: 1e-9)
        XCTAssertEqual(roundForDisplay(-0.04), 0)
    }

    func testFormatting() {
        XCTAssertEqual(formatMeasurement(33.69, unit: .degree), "33,7°")
        XCTAssertEqual(formatMeasurement(33.69, unit: .degree, localeIdentifier: "en_CA"), "33.7°")
        XCTAssertEqual(formatMeasurement(42, unit: .millimeter), "42,0\u{00a0}mm")
    }
}
