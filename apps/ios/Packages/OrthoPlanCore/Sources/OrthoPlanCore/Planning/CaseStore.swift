import Foundation

public enum CaseStoreError: Error, Equatable {
    case unsupportedVersion(Int)
    case notFound(UUID)
}

/// Stockage local des cas : un dossier par cas (`case.json` + image), écritures atomiques.
/// Fonctionne entièrement hors ligne ; les cas modifiés restent marqués `pendingSync`.
public final class CaseStore: @unchecked Sendable {
    public let root: URL
    private let fm = FileManager.default
    private let lock = NSLock()

    public init(root: URL) throws {
        self.root = root
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
    }

    /// Dossier « Application Support/Cases » de l'app.
    public static func appDefault() throws -> CaseStore {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return try CaseStore(root: base.appendingPathComponent("Cases", isDirectory: true))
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

    public func folder(for id: UUID) -> URL { root.appendingPathComponent(id.uuidString, isDirectory: true) }
    private func file(for id: UUID) -> URL { folder(for: id).appendingPathComponent("case.json") }

    /// Tous les cas lisibles, du plus récemment modifié au plus ancien. Un dossier illisible est ignoré.
    public func list() -> [LocalCase] {
        lock.lock(); defer { lock.unlock() }
        let dirs = (try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return dirs.compactMap { dir -> LocalCase? in
            guard let data = try? Data(contentsOf: dir.appendingPathComponent("case.json")),
                  let c = try? Self.decoder.decode(LocalCase.self, from: data),
                  c.schemaVersion <= LocalCase.schemaVersion else { return nil }
            return c
        }
        .sorted { $0.updatedAt > $1.updatedAt }
    }

    public func load(_ id: UUID) throws -> LocalCase {
        lock.lock(); defer { lock.unlock() }
        guard let data = try? Data(contentsOf: file(for: id)) else { throw CaseStoreError.notFound(id) }
        let c = try Self.decoder.decode(LocalCase.self, from: data)
        guard c.schemaVersion <= LocalCase.schemaVersion else { throw CaseStoreError.unsupportedVersion(c.schemaVersion) }
        return c
    }

    /// Enregistre le cas (date de modification et `pendingSync` mis à jour).
    @discardableResult
    public func save(_ c: LocalCase, now: Date = Date()) throws -> LocalCase {
        var c = c
        // ISO 8601 sans fractions de seconde : on tronque pour que la valeur rendue = la valeur relue.
        c.updatedAt = Date(timeIntervalSince1970: now.timeIntervalSince1970.rounded(.down))
        c.pendingSync = true
        lock.lock(); defer { lock.unlock() }
        try fm.createDirectory(at: folder(for: c.id), withIntermediateDirectories: true)
        try Self.encoder.encode(c).write(to: file(for: c.id), options: .atomic)
        return c
    }

    /// Copie l'image de la radiographie dans le dossier du cas et renvoie le nom du fichier.
    public func storeImage(_ data: Data, for id: UUID, fileExtension: String = "jpg") throws -> String {
        let name = "radiographie.\(fileExtension)"
        lock.lock(); defer { lock.unlock() }
        try fm.createDirectory(at: folder(for: id), withIntermediateDirectories: true)
        try data.write(to: folder(for: id).appendingPathComponent(name), options: .atomic)
        return name
    }

    public func imageURL(for c: LocalCase) -> URL? {
        c.imageFile.map { folder(for: c.id).appendingPathComponent($0) }
    }

    public func delete(_ id: UUID) throws {
        lock.lock(); defer { lock.unlock() }
        if fm.fileExists(atPath: folder(for: id).path) { try fm.removeItem(at: folder(for: id)) }
    }

    /// Cas en attente d'envoi (file de synchronisation).
    public func pendingSync() -> [LocalCase] { list().filter(\.pendingSync) }

    /// Marque un cas comme synchronisé sans changer sa date de modification.
    public func markSynced(_ id: UUID) throws {
        var c = try load(id)
        c.pendingSync = false
        lock.lock(); defer { lock.unlock() }
        try Self.encoder.encode(c).write(to: file(for: id), options: .atomic)
    }
}
