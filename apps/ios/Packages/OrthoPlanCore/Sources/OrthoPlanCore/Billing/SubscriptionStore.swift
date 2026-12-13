import Foundation

/// Abonnement mémorisé sur l'appareil (phase 8). Au premier lancement, un essai de 30 jours est
/// créé et enregistré : désinstaller l'app ne le prolonge pas une fois le compte synchronisé
/// (la source de vérité devient alors le serveur ou l'App Store).
public final class SubscriptionStore: @unchecked Sendable {
    public let file: URL
    private let lock = NSLock()

    public init(file: URL) throws {
        self.file = file
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    }

    public static func appDefault() throws -> SubscriptionStore {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return try SubscriptionStore(file: base.appendingPathComponent("subscription.json"))
    }

    private static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys]
        e.dateEncodingStrategy = .iso8601
        return e
    }()

    private static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return d
    }()

    /// Abonnement enregistré ; crée et enregistre l'essai s'il n'existe pas (ou est illisible).
    public func load(now: Date = Date()) -> SubscriptionSnapshot {
        lock.lock(); defer { lock.unlock() }
        if let data = try? Data(contentsOf: file),
           let sub = try? Self.decoder.decode(SubscriptionSnapshot.self, from: data) {
            return sub
        }
        let trial = SubscriptionSnapshot.newTrial(now: Self.truncated(now))
        try? Self.encoder.encode(trial).write(to: file, options: .atomic)
        return trial
    }

    public func save(_ sub: SubscriptionSnapshot) throws {
        lock.lock(); defer { lock.unlock() }
        try Self.encoder.encode(sub).write(to: file, options: .atomic)
    }

    /// ISO 8601 sans fractions de seconde : la valeur rendue est la valeur relue.
    private static func truncated(_ d: Date) -> Date {
        Date(timeIntervalSince1970: d.timeIntervalSince1970.rounded(.down))
    }
}
