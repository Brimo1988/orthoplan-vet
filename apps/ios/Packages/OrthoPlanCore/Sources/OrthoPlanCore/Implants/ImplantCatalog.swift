import Foundation

/// Bibliothèque d'implants GÉNÉRIQUES (phase 5), lue depuis le catalogue généré par
/// `packages/implants` (`catalog/demo-catalog.json`) : mêmes implants, mêmes tailles et mêmes formes
/// que l'app web. Les formes sont précalculées en millimètres (repère local, x = grand axe), pour
/// ne pas dupliquer leur construction en Swift.
public enum ImplantType: String, Codable, CaseIterable, Hashable, Sendable {
    case plate
    case tploPlate = "tplo_plate"
    case screw
    case cage
    case pin
    case wire
    case thrCup = "thr_cup"
    case thrStem = "thr_stem"
    case thrHead = "thr_head"
    case other
}

public struct ImplantDimensions: Codable, Hashable, Sendable {
    public let lengthMm: Double?
    public let widthMm: Double?
    public let diameterMm: Double?
    public let thicknessMm: Double?
    public let holes: Int?
    public let holeDiameterMm: Double?
    public let headWidthMm: Double?
    public let headLengthMm: Double?
    public let distalWidthMm: Double?
    public let neckLengthMm: Double?
}

/// Forme à l'échelle, en mm. `holes` : [x, y, rayon].
public struct ImplantShape: Codable, Hashable, Sendable {
    public let outline: [[Double]]
    public let holes: [[Double]]
    public let details: [[[Double]]]

    public struct Bounds: Hashable, Sendable {
        public let minX: Double, minY: Double, maxX: Double, maxY: Double
        public var width: Double { maxX - minX }
        public var height: Double { maxY - minY }
    }

    /// Boîte englobante du contour et des trous.
    public var bounds: Bounds {
        var minX = Double.infinity, minY = Double.infinity
        var maxX = -Double.infinity, maxY = -Double.infinity
        for p in outline where p.count >= 2 {
            minX = min(minX, p[0]); maxX = max(maxX, p[0])
            minY = min(minY, p[1]); maxY = max(maxY, p[1])
        }
        for h in holes where h.count >= 3 {
            minX = min(minX, h[0] - h[2]); maxX = max(maxX, h[0] + h[2])
            minY = min(minY, h[1] - h[2]); maxY = max(maxY, h[1] + h[2])
        }
        if !minX.isFinite { return Bounds(minX: 0, minY: 0, maxX: 0, maxY: 0) }
        return Bounds(minX: minX, minY: minY, maxX: maxX, maxY: maxY)
    }
}

public struct ImplantSize: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public let label: String
    public let reference: String?
    public let dimensions: ImplantDimensions
    public let shape: ImplantShape
}

public struct Implant: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public let manufacturer: String
    public let name: String
    public let type: ImplantType
    public let system: String?
    public let reference: String?
    public let source: String
    public let sizes: [ImplantSize]
}

public enum ImplantCatalogError: Error, Equatable {
    case unsupportedVersion(Int)
    case empty
}

public struct ImplantCatalog: Codable, Sendable {
    public static let supportedVersion = 1
    public let version: Int
    public let implants: [Implant]

    public static func decode(_ data: Data) throws -> ImplantCatalog {
        let catalog = try JSONDecoder().decode(ImplantCatalog.self, from: data)
        guard catalog.version == supportedVersion else {
            throw ImplantCatalogError.unsupportedVersion(catalog.version)
        }
        guard !catalog.implants.isEmpty else { throw ImplantCatalogError.empty }
        return catalog
    }

    /// Même recherche que le web : insensible à la casse et aux accents, sur le nom, le système,
    /// le fabricant et les références.
    public func filtered(text: String = "", type: ImplantType? = nil) -> [Implant] {
        let words = ImplantCatalog.fold(text).split(separator: " ").map(String.init)
        return implants.filter { implant in
            if let type, implant.type != type { return false }
            if words.isEmpty { return true }
            let haystack = ImplantCatalog.fold(
                ([implant.name, implant.manufacturer, implant.system ?? "", implant.reference ?? ""]
                    + implant.sizes.compactMap(\.reference)).joined(separator: " ")
            )
            return words.allSatisfy { haystack.contains($0) }
        }
    }

    static func fold(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
