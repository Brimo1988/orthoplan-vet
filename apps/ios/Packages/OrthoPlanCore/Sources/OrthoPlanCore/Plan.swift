import Foundation

/// Sous-ensemble Codable du format de plan (SCHEMA_PLAN.md, schemaVersion 1.0.0).
/// Les objets d'annotation sont conservés tels quels (JSONValue) en Phase 0 ; ils seront
/// typés en Phase 7. Un plan lu puis réécrit ne perd aucune donnée.
public struct Plan: Codable, Equatable {
    public static let schemaVersion = "1.0.0"

    public var schemaVersion: String
    public var id: String
    public var caseId: String
    public var radiographId: String
    public var revision: Int
    public var createdAt: String
    public var updatedAt: String
    public var image: ImageSettings
    public var orientation: Orientation
    public var calibration: Calibration?
    public var layers: [Layer]
    public var objects: [JSONValue]
    public var wizards: [JSONValue]?
    public var client: Client

    public struct Point: Codable, Equatable { public var x: Double; public var y: Double }
    public struct ImageSettings: Codable, Equatable {
        public var widthPx: Int
        public var heightPx: Int
        public var brightness: Double?
        public var contrast: Double?
        public var invert: Bool?
        public var rotationDeg: Double?
        public var flipHorizontal: Bool?
        public var flipVertical: Bool?
    }
    public struct Orientation: Codable, Equatable { public var laterality: String; public var view: String }
    public struct Calibration: Codable, Equatable {
        public var a: Point
        public var b: Point
        public var knownLengthMm: Double
        public var mmPerPx: Double
        public var method: String?
    }
    public struct Layer: Codable, Equatable {
        public var id: String
        public var name: String
        public var visible: Bool?
        public var locked: Bool?
        public var order: Int
    }
    public struct Client: Codable, Equatable { public var platform: String; public var appVersion: String }

    private enum CodingKeys: String, CodingKey {
        case schemaVersion, id, caseId, radiographId, revision, createdAt, updatedAt, image, orientation
        case calibration, layers, objects, wizards, client
    }

    public static func decode(_ data: Data) throws -> Plan {
        let plan = try JSONDecoder().decode(Plan.self, from: data)
        guard plan.schemaVersion == Plan.schemaVersion else {
            throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "schemaVersion non prise en charge : \(plan.schemaVersion)"))
        }
        return plan
    }
}

/// Valeur JSON arbitraire, pour conserver sans perte les champs non encore typés.
public enum JSONValue: Codable, Equatable {
    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .number(let n): try c.encode(n)
        case .bool(let b): try c.encode(b)
        case .object(let o): try c.encode(o)
        case .array(let a): try c.encode(a)
        case .null: try c.encodeNil()
        }
    }
}
