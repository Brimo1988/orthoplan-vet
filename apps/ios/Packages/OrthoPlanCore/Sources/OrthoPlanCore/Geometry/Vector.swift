import Foundation

// Port Swift de packages/core/src/vec.ts et errors.ts.
// Repère image : pixels de l'image originale, origine en haut à gauche, x → droite, y → bas.
// Angles en degrés, sens HORAIRE positif à l'écran.

/// Erreurs géométriques ; `code` est identique à TypeScript (cas de référence partagés).
public enum GeometryError: Error, Equatable {
    /// Entrée sans sens géométrique (points confondus, alignés, segment nul…).
    case degenerate(String)
    /// Valeur hors domaine (longueur connue ≤ 0, nombre de points insuffisant…).
    case invalidInput(String)

    public var code: String {
        switch self {
        case .degenerate: return "DEGENERATE"
        case .invalidInput: return "INVALID_INPUT"
        }
    }
}

/// Point (ou vecteur) en pixels de l'image originale.
public struct Point2D: Equatable, Hashable, Codable, Sendable {
    public var x: Double
    public var y: Double

    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }

    public static func + (p: Point2D, q: Point2D) -> Point2D { Point2D(x: p.x + q.x, y: p.y + q.y) }
    public static func - (p: Point2D, q: Point2D) -> Point2D { Point2D(x: p.x - q.x, y: p.y - q.y) }
    public static func * (p: Point2D, k: Double) -> Point2D { Point2D(x: p.x * k, y: p.y * k) }
}

/// Segment ou droite définie par deux points (`a` puis `b` : l'ordre compte pour les axes orientés).
public struct Line2D: Equatable, Sendable {
    public var a: Point2D
    public var b: Point2D

    public init(_ a: Point2D, _ b: Point2D) {
        self.a = a
        self.b = b
    }
}

public func dot(_ p: Point2D, _ q: Point2D) -> Double { p.x * q.x + p.y * q.y }
/// Produit vectoriel 2D (composante z). Positif si `q` est « horaire » par rapport à `p` à l'écran.
public func cross(_ p: Point2D, _ q: Point2D) -> Double { p.x * q.y - p.y * q.x }
public func norm(_ p: Point2D) -> Double { hypot(p.x, p.y) }
public func distancePx(_ a: Point2D, _ b: Point2D) -> Double { hypot(b.x - a.x, b.y - a.y) }
public func midpoint(_ a: Point2D, _ b: Point2D) -> Point2D { Point2D(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2) }
/// Perpendiculaire obtenue par rotation de +90° (horaire à l'écran).
public func perp(_ p: Point2D) -> Point2D { Point2D(x: -p.y, y: p.x) }

public func degToRad(_ deg: Double) -> Double { deg * Double.pi / 180 }
public func radToDeg(_ rad: Double) -> Double { rad * 180 / Double.pi }

/// Ramène un angle dans ]-180°, 180°].
public func normalizeDeg180(_ deg: Double) -> Double {
    var r = deg.truncatingRemainder(dividingBy: 360)
    if r <= -180 {
        r += 360
    } else if r > 180 {
        r -= 360
    }
    return r
}

/// Vecteur unitaire ; lève `.degenerate` si le vecteur est nul.
public func unit(_ p: Point2D) throws -> Point2D {
    let n = norm(p)
    guard n > 0 else { throw GeometryError.degenerate("vecteur de longueur nulle") }
    return Point2D(x: p.x / n, y: p.y / n)
}

/// Direction (non normalisée) d'une droite ; lève `.degenerate` si ses deux points sont confondus.
public func direction(_ line: Line2D) throws -> Point2D {
    let d = line.b - line.a
    guard norm(d) > 0 else { throw GeometryError.degenerate("droite définie par deux points confondus") }
    return d
}
