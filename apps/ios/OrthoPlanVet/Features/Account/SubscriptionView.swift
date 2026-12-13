import OrthoPlanCore
import StoreKit
import SwiftUI

/// Écran « Abonnement » : état actuel, formules App Store (StoreKit 2), restauration.
struct SubscriptionView: View {
    @Environment(SubscriptionModel.self) private var subscription

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: OPSpace.s4) {
                StatusCard(entitlement: subscription.entitlement)

                Text("Formules")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                SubscriptionStoreView(productIDs: SubscriptionModel.productIDs) {
                    VStack(spacing: OPSpace.s2) {
                        Image(systemName: "stethoscope")
                            .font(.largeTitle)
                            .foregroundStyle(OPColor.primary)
                            .accessibilityHidden(true)
                        Text("OrthoPlan Vet Pro")
                            .font(.title2.bold())
                        Text("Planification illimitée, PDF, partage et synchronisation.")
                            .font(.subheadline)
                            .foregroundStyle(OPColor.textMuted)
                            .multilineTextAlignment(.center)
                    }
                }
                .subscriptionStoreButtonLabel(.multiline)
                .storeButton(.visible, for: .restorePurchases)
                .frame(minHeight: 360)
                .accessibilityIdentifier("subscription-store")

                Text("Si l'abonnement prend fin, vos cas restent consultables et exportables en lecture seule. Rien n'est supprimé.")
                    .font(.footnote)
                    .foregroundStyle(OPColor.textMuted)

                #if DEBUG
                GroupBox("Démo (version de développement)") {
                    HStack {
                        Button("Simuler la fin de l'essai") { subscription.expireLocalTrial() }
                            .accessibilityIdentifier("demo-expire")
                        Spacer()
                        Button("Réinitialiser l'essai") { subscription.resetLocalTrial() }
                    }
                    .buttonStyle(.bordered)
                }
                #endif
            }
            .padding(OPSpace.s4)
        }
        .background(OPColor.bg)
        .navigationTitle("Abonnement")
        .task { await subscription.refresh() }
        .accessibilityIdentifier("subscription")
    }
}

private struct StatusCard: View {
    let entitlement: Entitlement

    private var title: String {
        switch entitlement.state {
        case .trial: "Essai gratuit"
        case .active: "Abonnement actif"
        case .grace: "Paiement en attente"
        case .readOnly: "Lecture seule"
        }
    }

    private var detail: String {
        switch entitlement.state {
        case .trial: "Encore \(entitlement.daysLeft) jour(s) d'essai, toutes fonctions incluses."
        case .active: entitlement.writeUntil == nil ? "Toutes les fonctions sont incluses." : "Renouvellement dans \(entitlement.daysLeft) jour(s)."
        case .grace: "Mettez à jour votre paiement : écriture possible encore \(entitlement.daysLeft) jour(s)."
        case .readOnly: "Vos cas restent consultables et exportables. Abonnez-vous pour les modifier."
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: OPSpace.s3) {
            Image(systemName: entitlement.canWrite ? "checkmark.seal" : "lock")
                .font(.title2)
                .foregroundStyle(entitlement.canWrite ? OPColor.primary : OPColor.warning)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: OPSpace.s1) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(OPColor.textMuted)
            }
            Spacer(minLength: 0)
        }
        .padding(OPSpace.s4)
        .background(OPColor.surface2, in: RoundedRectangle(cornerRadius: OPRadius.md))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("entitlement-state")
    }
}

/// Bandeau affiché en lecture seule, en période de grâce ou en fin d'essai (≤ 7 jours).
struct EntitlementBanner: View {
    @Environment(SubscriptionModel.self) private var subscription
    var onSubscribe: () -> Void = {}

    var body: some View {
        let e = subscription.entitlement
        if e.state == .readOnly || e.state == .grace || (e.state == .trial && e.daysLeft <= 7) {
            HStack(spacing: OPSpace.s2) {
                Image(systemName: e.canWrite ? "clock" : "lock").accessibilityHidden(true)
                Text(message(e)).font(.footnote)
                Spacer(minLength: 0)
                Button("Voir les formules", action: onSubscribe)
                    .font(.footnote.bold())
            }
            .padding(OPSpace.s3)
            .background(OPColor.surface2)
            .foregroundStyle(e.canWrite ? OPColor.text : OPColor.warning)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("entitlement-banner")
        }
    }

    private func message(_ e: Entitlement) -> String {
        switch e.state {
        case .readOnly: "Lecture seule : vos cas restent consultables."
        case .grace: "Paiement en attente : \(e.daysLeft) jour(s) restant(s)."
        default: "Essai : \(e.daysLeft) jour(s) restant(s)."
        }
    }
}
