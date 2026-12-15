import Observation
import OrthoPlanCore
import StoreKit
import SwiftUI

/// État de l'abonnement dans l'app (phase 8).
/// Source : un abonnement App Store vérifié (StoreKit 2) s'il existe, sinon l'essai mémorisé
/// sur l'appareil. La règle d'accès est celle du cœur partagé (`Entitlement`).
@MainActor
@Observable
final class SubscriptionModel {
    /// Identifiants des produits à créer dans App Store Connect (groupe « OrthoPlan Vet Pro »).
    static let productIDs = ["ca.orthoplanvet.pro.monthly", "ca.orthoplanvet.pro.annual"]

    private(set) var snapshot: SubscriptionSnapshot
    private(set) var now = Date()
    var lastError: String?
    private let store: SubscriptionStore?
    private var updates: Task<Void, Never>?

    var entitlement: Entitlement { Entitlement.evaluate(snapshot, now: now) }

    init() {
        let args = ProcessInfo.processInfo.arguments
        if args.contains("-uitest") {
            let file = FileManager.default.temporaryDirectory
                .appendingPathComponent("uitest-sub-\(UUID().uuidString).json")
            store = try? SubscriptionStore(file: file)
        } else {
            store = try? SubscriptionStore.appDefault()
        }
        snapshot = store?.load() ?? .newTrial(now: Date())
        // Tests d'interface : « -readonly » simule un essai terminé.
        if args.contains("-readonly") { expireLocalTrial() }
        updates = Task { [weak self] in
            for await result in StoreKit.Transaction.updates {
                if case .verified(let t) = result { await t.finish() }
                await self?.refresh()
            }
        }
    }

    /// Relit les droits App Store ; à appeler au lancement et au retour au premier plan.
    func refresh() async {
        now = Date()
        var best: StoreKit.Transaction?
        for await result in StoreKit.Transaction.currentEntitlements {
            guard case .verified(let t) = result, Self.productIDs.contains(t.productID), t.revocationDate == nil else { continue }
            if (t.expirationDate ?? .distantFuture) > (best?.expirationDate ?? .distantPast) { best = t }
        }
        if let best {
            let plan: SubscriptionPlan = best.productID.hasSuffix("annual") ? .annual : .monthly
            apply(SubscriptionSnapshot(status: .active, plan: plan, provider: .appStore,
                                       trialEndsAt: snapshot.trialEndsAt, currentPeriodEnd: best.expirationDate))
        } else if snapshot.provider == .appStore {
            // Plus aucun droit App Store : l'abonnement est échu, les données restent en lecture.
            var s = snapshot
            s.status = .expired
            apply(s)
        }
    }

    func restore() async {
        do {
            try await AppStore.sync()
        } catch {
            lastError = "Restauration impossible pour le moment."
        }
        await refresh()
    }

    /// Démo et tests : termine l'essai local (lecture seule).
    func expireLocalTrial() {
        var s = snapshot
        s.status = .trialing
        s.provider = .none
        s.trialEndsAt = Date().addingTimeInterval(-60)
        apply(s)
    }

    /// Démo : remet un essai de 30 jours.
    func resetLocalTrial() { apply(.newTrial(now: Date())) }

    private func apply(_ s: SubscriptionSnapshot) {
        snapshot = s
        now = Date()
        try? store?.save(s)
    }
}
