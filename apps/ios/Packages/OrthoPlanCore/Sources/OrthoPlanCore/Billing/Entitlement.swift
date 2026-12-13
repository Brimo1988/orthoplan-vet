import Foundation

/// Droits d'utilisation liés à l'abonnement (phase 8). Port de packages/core/src/entitlement.ts,
/// validé par les mêmes cas (packages/core/billing-cases/entitlement.json).
/// Essai : écriture jusqu'à `trialEndsAt` ; actif ou paiement en retard : jusqu'à 3 jours après
/// `currentPeriodEnd` ; sinon lecture seule (rien n'est supprimé).
public enum SubscriptionStatus: String, Codable, Sendable { case trialing, active, pastDue = "past_due", canceled, expired }
public enum SubscriptionPlan: String, Codable, Sendable { case trial, monthly, annual }
public enum BillingProvider: String, Codable, Sendable { case none, stripe, appStore = "app_store" }

public struct SubscriptionSnapshot: Codable, Equatable, Sendable {
    public var status: SubscriptionStatus
    public var plan: SubscriptionPlan
    public var provider: BillingProvider
    public var trialEndsAt: Date?
    public var currentPeriodEnd: Date?

    public init(status: SubscriptionStatus, plan: SubscriptionPlan, provider: BillingProvider,
                trialEndsAt: Date?, currentPeriodEnd: Date?) {
        self.status = status
        self.plan = plan
        self.provider = provider
        self.trialEndsAt = trialEndsAt
        self.currentPeriodEnd = currentPeriodEnd
    }

    /// Abonnement créé au premier lancement : essai de 30 jours.
    public static func newTrial(now: Date) -> SubscriptionSnapshot {
        SubscriptionSnapshot(status: .trialing, plan: .trial, provider: .none,
                             trialEndsAt: now.addingTimeInterval(Entitlement.trialDays * Entitlement.day),
                             currentPeriodEnd: nil)
    }
}

public struct Entitlement: Equatable, Sendable {
    public enum State: String, Sendable { case trial, active, grace, readOnly }

    public static let trialDays: Double = 30
    public static let graceDays: Double = 3
    static let day: TimeInterval = 86_400

    public let state: State
    public let canWrite: Bool
    public let daysLeft: Int
    public let writeUntil: Date?

    public static let readOnly = Entitlement(state: .readOnly, canWrite: false, daysLeft: 0, writeUntil: nil)

    private static func daysUntil(_ end: Date, _ now: Date) -> Int {
        max(0, Int((end.timeIntervalSince(now) / day).rounded(.up)))
    }

    public static func evaluate(_ sub: SubscriptionSnapshot?, now: Date) -> Entitlement {
        guard let sub else { return .readOnly }
        switch sub.status {
        case .trialing:
            guard let end = sub.trialEndsAt, end > now else { return .readOnly }
            return Entitlement(state: .trial, canWrite: true, daysLeft: daysUntil(end, now), writeUntil: end)
        case .active, .pastDue:
            guard let periodEnd = sub.currentPeriodEnd else {
                return Entitlement(state: .active, canWrite: true, daysLeft: 0, writeUntil: nil)
            }
            let graceEnd = periodEnd.addingTimeInterval(graceDays * day)
            if graceEnd < now { return .readOnly }
            if sub.status == .active, periodEnd >= now {
                return Entitlement(state: .active, canWrite: true, daysLeft: daysUntil(periodEnd, now), writeUntil: periodEnd)
            }
            return Entitlement(state: .grace, canWrite: true, daysLeft: daysUntil(graceEnd, now), writeUntil: graceEnd)
        case .canceled, .expired:
            return .readOnly
        }
    }
}
