import Foundation

// Port Swift de packages/core/src/intersection.ts et transform.ts.

public struct LineIntersection: Equatable, Sendable {
    public var point: Point2D
    /// Paramètre sur la droite 1 (dans [0, 1] = sur le segment).
    public var t: Double
    /// Paramètre sur la droite 2.
    public var u: Double
}

/// Intersection de deux droites INFINIES ; nil si parallèles.
public func lineIntersection(_ line1: Line2D, _ line2: Line2D) throws -> LineIntersection? {
    let r = try direction(line1)
    let s = try direction(line2)
    let denom = cross(r, s)
    if abs(denom) <= 1e-8 * norm(r) * norm(s) { return nil }
    let qp = line2.a - line1.a
    let t = cross(qp, s) / denom
    let u = cross(qp, r) / denom
    return LineIntersection(point: line1.a + r * t, t: t, u: u)
}

/// Intersection de deux SEGMENTS (extrémités incluses), ou nil.
public func segmentIntersection(_ seg1: Line2D, _ seg2: Line2D) throws -> Point2D? {
    guard let hit = try lineIntersection(seg1, seg2) else { return nil }
    let eps = 1e-12
    let inside = { (v: Double) in v >= -eps && v <= 1 + eps }
    return inside(hit.t) && inside(hit.u) ? hit.point : nil
}

/// Matrice affine au format CGAffineTransform : x' = a·x + c·y + e ; y' = b·x + d·y + f.
public struct Affine2D: Equatable, Sendable {
    public var a, b, c, d, e, f: Double

    public init(a: Double, b: Double, c: Double, d: Double, e: Double, f: Double) {
        self.a = a
        self.b = b
        self.c = c
        self.d = d
        self.e = e
        self.f = f
    }

    public static let identity = Affine2D(a: 1, b: 0, c: 0, d: 1, e: 0, f: 0)
}

/// Déplacement d'un fragment (`osteotomy.transform`) : rotation autour de `pivot`, PUIS translation.
public struct FragmentTransform2D: Equatable, Codable, Sendable {
    public var pivot: Point2D
    public var rotationDeg: Double
    public var translation: Point2D

    public init(pivot: Point2D, rotationDeg: Double, translation: Point2D) {
        self.pivot = pivot
        self.rotationDeg = rotationDeg
        self.translation = translation
    }
}

public func translation(_ t: Point2D) -> Affine2D {
    Affine2D(a: 1, b: 0, c: 0, d: 1, e: t.x, f: t.y)
}

/// Cosinus et sinus, exacts aux multiples de 90° (évite cos(90°) ≈ 6e-17).
private func exactCosSin(_ n: Double) -> (Double, Double) {
    switch n {
    case 0: return (1, 0)
    case 90: return (0, 1)
    case 180: return (-1, 0)
    case -90: return (0, -1)
    default: return (cos(degToRad(n)), sin(degToRad(n)))
    }
}

/// Rotation de `deg` degrés (horaire à l'écran) autour de `pivot`. Exacte aux multiples de 90°.
public func rotationAbout(_ pivot: Point2D, deg: Double) -> Affine2D {
    let (cs, sn) = exactCosSin(normalizeDeg180(deg))
    return Affine2D(
        a: cs, b: sn, c: -sn, d: cs,
        e: pivot.x - cs * pivot.x + sn * pivot.y,
        f: pivot.y - sn * pivot.x - cs * pivot.y
    )
}

/// Composition : applique `first`, PUIS `second`.
public func compose(_ first: Affine2D, _ second: Affine2D) -> Affine2D {
    Affine2D(
        a: second.a * first.a + second.c * first.b,
        b: second.b * first.a + second.d * first.b,
        c: second.a * first.c + second.c * first.d,
        d: second.b * first.c + second.d * first.d,
        e: second.a * first.e + second.c * first.f + second.e,
        f: second.b * first.e + second.d * first.f + second.f
    )
}

/// Compose une suite de transformations, appliquées dans l'ordre.
public func composeAll(_ steps: [Affine2D]) -> Affine2D {
    steps.reduce(Affine2D.identity) { compose($0, $1) }
}

/// Inverse ; lève `.degenerate` si la matrice n'est pas inversible.
public func invert(_ m: Affine2D) throws -> Affine2D {
    let det = m.a * m.d - m.b * m.c
    guard det.isFinite, abs(det) >= 1e-12 else { throw GeometryError.degenerate("transformation non inversible") }
    return Affine2D(
        a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det,
        e: (m.c * m.f - m.d * m.e) / det,
        f: (m.b * m.e - m.a * m.f) / det
    )
}

public func applyToPoint(_ m: Affine2D, _ p: Point2D) -> Point2D {
    Point2D(x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f)
}

/// Angle de rotation d'une transformation rigide, dans ]-180°, 180°].
public func rotationDegOf(_ m: Affine2D) -> Double {
    let deg = radToDeg(atan2(m.b, m.a))
    return deg == -180 ? 180 : deg
}

/// Matrice d'un déplacement de fragment : rotation autour du pivot, PUIS translation.
public func fragmentMatrix(_ t: FragmentTransform2D) -> Affine2D {
    compose(rotationAbout(t.pivot, deg: t.rotationDeg), translation(t.translation))
}

/// Position d'un point du fragment après déplacement.
public func applyFragmentTransform(_ t: FragmentTransform2D, _ p: Point2D) -> Point2D {
    applyToPoint(fragmentMatrix(t), p)
}
