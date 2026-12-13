import Foundation
import XCTest
@testable import OrthoPlanCore

/// Phase 8 : essai mémorisé sur l'appareil, export et effacement des données (Loi 25).
final class AccountDataTests: XCTestCase {
    private var dir: URL!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("opv-account-\(UUID().uuidString)")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: dir)
    }

    func testTrialIsCreatedOnceAndPersisted() throws {
        let store = try SubscriptionStore(file: dir.appendingPathComponent("subscription.json"))
        let t0 = Date(timeIntervalSince1970: 1_700_000_000)
        let first = store.load(now: t0)
        XCTAssertEqual(first.status, .trialing)
        XCTAssertEqual(first.trialEndsAt, t0.addingTimeInterval(30 * 86_400))
        // Un second lancement plus tard ne recrée pas d'essai.
        let later = store.load(now: t0.addingTimeInterval(40 * 86_400))
        XCTAssertEqual(later, first)
        XCTAssertFalse(Entitlement.evaluate(later, now: t0.addingTimeInterval(40 * 86_400)).canWrite)
    }

    func testSavedSubscriptionIsReadBack() throws {
        let store = try SubscriptionStore(file: dir.appendingPathComponent("subscription.json"))
        let sub = SubscriptionSnapshot(status: .active, plan: .annual, provider: .appStore,
                                       trialEndsAt: nil, currentPeriodEnd: Date(timeIntervalSince1970: 1_800_000_000))
        try store.save(sub)
        XCTAssertEqual(store.load(), sub)
    }

    func testExportThenEraseAll() throws {
        let cases = try CaseStore(root: dir.appendingPathComponent("Cases"))
        let a = try cases.save(LocalCase(title: "A"))
        _ = try cases.storeImage(Data([1, 2, 3]), for: a.id)
        try cases.save(LocalCase(title: "B"))

        let export = cases.export(subscription: .newTrial(now: Date(timeIntervalSince1970: 0)))
        let decoded = try DataExport.decode(export.encoded())
        XCTAssertEqual(decoded.format, "orthoplan-vet.export/1")
        XCTAssertEqual(decoded.source, "ios")
        XCTAssertEqual(Set(decoded.cases.map(\.title)), ["A", "B"])
        XCTAssertEqual(decoded.subscription?.status, .trialing)

        XCTAssertEqual(try cases.eraseAll(), 2)
        XCTAssertTrue(cases.list().isEmpty)
        let left = try FileManager.default.contentsOfDirectory(atPath: cases.root.path)
        XCTAssertTrue(left.isEmpty, "aucune image ne doit rester : \(left)")
    }
}
