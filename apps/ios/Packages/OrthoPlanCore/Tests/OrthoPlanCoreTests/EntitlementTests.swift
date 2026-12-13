import Foundation
import XCTest
@testable import OrthoPlanCore

/// Rejoue packages/core/billing-cases/entitlement.json (mêmes cas que vitest).
final class EntitlementTests: XCTestCase {
    private struct Fixture: Decodable { let cases: [Case] }
    private struct Case: Decodable {
        let name: String
        let now: Date
        let sub: SubscriptionSnapshot?
        let expected: Expected
    }
    private struct Expected: Decodable {
        let state: String
        let canWrite: Bool
        let daysLeft: Int
        let writeUntil: Date?
    }

    private func repoFile(_ rel: String) -> URL {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            if FileManager.default.fileExists(atPath: dir.appendingPathComponent("pnpm-workspace.yaml").path) {
                return dir.appendingPathComponent(rel)
            }
            dir.deleteLastPathComponent()
        }
        fatalError("racine du dépôt introuvable")
    }

    func testSharedCases() throws {
        let data = try Data(contentsOf: repoFile("packages/core/billing-cases/entitlement.json"))
        let decoder = JSONDecoder()
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        decoder.dateDecodingStrategy = .custom { d in
            let s = try d.singleValueContainer().decode(String.self)
            guard let date = iso.date(from: s) else {
                throw DecodingError.dataCorrupted(.init(codingPath: d.codingPath, debugDescription: s))
            }
            return date
        }
        let fixture = try decoder.decode(Fixture.self, from: data)
        XCTAssertGreaterThanOrEqual(fixture.cases.count, 10)
        for c in fixture.cases {
            let e = Entitlement.evaluate(c.sub, now: c.now)
            XCTAssertEqual(e.state.rawValue, c.expected.state, c.name)
            XCTAssertEqual(e.canWrite, c.expected.canWrite, c.name)
            XCTAssertEqual(e.daysLeft, c.expected.daysLeft, c.name)
            XCTAssertEqual(e.writeUntil, c.expected.writeUntil, c.name)
        }
    }

    func testNewTrialIsWritableFor30Days() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let e = Entitlement.evaluate(.newTrial(now: now), now: now)
        XCTAssertEqual(e.state, .trial)
        XCTAssertTrue(e.canWrite)
        XCTAssertEqual(e.daysLeft, 30)
    }
}
