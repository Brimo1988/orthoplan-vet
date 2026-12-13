import Foundation

/// Export portable et effacement des données de l'utilisateur (Loi 25 / droits d'accès et
/// d'effacement). Même format que l'export du site web (`orthoplan-vet.export/1`) ; les images
/// restent dans le dossier de chaque cas et ne sont pas incluses dans le JSON.
public struct DataExport: Codable, Sendable {
    public static let format = "orthoplan-vet.export/1"

    public var format: String
    public var exportedAt: Date
    public var source: String
    public var cases: [LocalCase]
    public var subscription: SubscriptionSnapshot?

    public init(exportedAt: Date, cases: [LocalCase], subscription: SubscriptionSnapshot?) {
        self.format = Self.format
        self.exportedAt = exportedAt
        self.source = "ios"
        self.cases = cases
        self.subscription = subscription
    }

    public func encoded() throws -> Data {
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys]
        e.dateEncodingStrategy = .iso8601
        return try e.encode(self)
    }

    public static func decode(_ data: Data) throws -> DataExport {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return try d.decode(DataExport.self, from: data)
    }
}

extension CaseStore {
    /// Instantané de tous les cas pour l'export.
    public func export(subscription: SubscriptionSnapshot?, now: Date = Date()) -> DataExport {
        DataExport(exportedAt: Date(timeIntervalSince1970: now.timeIntervalSince1970.rounded(.down)),
                   cases: list(), subscription: subscription)
    }

    /// Supprime tous les cas et leurs images. Renvoie le nombre de cas supprimés.
    @discardableResult
    public func eraseAll() throws -> Int {
        let all = list()
        for c in all { try delete(c.id) }
        // Dossiers orphelins éventuels (cas illisibles) : effacés aussi.
        let rest = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        for url in rest { try FileManager.default.removeItem(at: url) }
        return all.count
    }
}
