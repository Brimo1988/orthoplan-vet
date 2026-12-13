import Foundation

// Phase 7 — cas de planification enregistrés SUR L'APPAREIL (hors ligne, D48).
// Un cas = une radiographie + sa calibration + l'assistant TPLO + les implants posés.
// Aucune donnée de santé ou de contact n'est journalisée.

public enum Species: String, Codable, CaseIterable, Sendable { case dog, cat }
public enum Laterality: String, Codable, CaseIterable, Sendable { case left, right }

/// Calibration par segment de longueur connue (règle, bille…).
public struct LocalCalibration: Equatable, Codable, Sendable {
    public var a: Point2D
    public var b: Point2D
    public var knownLengthMm: Double

    public init(a: Point2D, b: Point2D, knownLengthMm: Double) {
        self.a = a
        self.b = b
        self.knownLengthMm = knownLengthMm
    }

    /// Échelle (mm par pixel) ; nil si les points sont confondus ou la longueur invalide.
    public var mmPerPx: Double? { try? calibrateLine(a, b, knownLengthMm: knownLengthMm).mmPerPx }
}

/// Implant posé sur la radiographie, avec une copie figée du catalogue pour le PDF.
public struct LocalImplant: Equatable, Codable, Identifiable, Sendable {
    public var id: UUID
    public var implantId: String
    public var sizeId: String
    public var name: String
    public var sizeLabel: String
    public var pose: ImplantPose

    public init(id: UUID = UUID(), implantId: String, sizeId: String, name: String, sizeLabel: String, pose: ImplantPose) {
        self.id = id
        self.implantId = implantId
        self.sizeId = sizeId
        self.name = name
        self.sizeLabel = sizeLabel
        self.pose = pose
    }
}

public struct LocalCase: Equatable, Codable, Identifiable, Sendable {
    public static let schemaVersion = 1

    public var schemaVersion: Int
    public var id: UUID
    public var title: String
    public var patientName: String
    public var species: Species
    public var weightKg: Double?
    public var laterality: Laterality
    public var createdAt: Date
    public var updatedAt: Date
    /// Nom du fichier image dans le dossier du cas (nil tant qu'aucune radio n'est importée).
    public var imageFile: String?
    public var imageWidthPx: Double
    public var imageHeightPx: Double
    /// Crédit de l'image quand elle vient d'une source sous licence libre (exemple fourni).
    public var imageCredit: String?
    public var calibration: LocalCalibration?
    public var tplo: TploWizardInput
    public var implants: [LocalImplant]
    public var notes: String
    /// À envoyer au serveur quand la synchronisation sera disponible.
    public var pendingSync: Bool

    public init(
        id: UUID = UUID(),
        title: String,
        patientName: String = "",
        species: Species = .dog,
        weightKg: Double? = nil,
        laterality: Laterality = .left,
        now: Date = Date()
    ) {
        schemaVersion = Self.schemaVersion
        self.id = id
        self.title = title
        self.patientName = patientName
        self.species = species
        self.weightKg = weightKg
        self.laterality = laterality
        // Seconde entière : le JSON (ISO 8601) ne garde pas les fractions.
        let t = Date(timeIntervalSince1970: now.timeIntervalSince1970.rounded(.down))
        createdAt = t
        updatedAt = t
        imageFile = nil
        imageWidthPx = 0
        imageHeightPx = 0
        calibration = nil
        tplo = TploWizardInput()
        implants = []
        notes = ""
        pendingSync = true
    }

    public var mmPerPx: Double? { calibration?.mmPerPx }

    /// Résultat TPLO si tous les points sont posés et la géométrie valide.
    public var tploResult: TploWizardResult? {
        guard tplo.isComplete else { return nil }
        return try? TploWizard.compute(tplo, mmPerPx: mmPerPx)
    }

    /// Formes placées (pixels image) et chevauchements ; vide sans calibration.
    public func placedImplants(catalog: ImplantCatalog) -> (shapes: [UUID: PlacedShape], collisions: Set<UUID>) {
        guard let mmPerPx else { return ([:], []) }
        var shapes: [UUID: PlacedShape] = [:]
        var footprints: [ImplantFootprint] = []
        for item in implants {
            guard let size = catalog.size(implantId: item.implantId, sizeId: item.sizeId),
                  let placed = try? placeShape(size.shape, pose: item.pose, mmPerPx: mmPerPx) else { continue }
            shapes[item.id] = placed
            footprints.append(ImplantFootprint(id: item.id.uuidString, hull: convexHull(placed.outline)))
        }
        let ids = findCollisions(footprints).flatMap { $0 }.compactMap(UUID.init(uuidString:))
        return (shapes, Set(ids))
    }
}
