import Foundation

// Port Swift de packages/core/src/calibration.ts et measure.ts.

public enum CalibrationMethod: String, Codable, Sendable {
    case line
    case sphere
}

/// Résultat d'une calibration (champs du format de plan `calibration`).
public struct CalibrationResult: Equatable, Sendable {
    public var a: Point2D
    public var b: Point2D
    public var knownLengthMm: Double
    public var mmPerPx: Double
    public var method: CalibrationMethod
}

/// Calibration par bille : champs du plan + cercle ajusté.
public struct SphereCalibrationResult: Equatable, Sendable {
    public var calibration: CalibrationResult
    public var center: Point2D
    public var radiusPx: Double
    public var rmsResidualPx: Double
}

/// Vérifie qu'un facteur mm/px est utilisable (fini et strictement positif).
public func assertMmPerPx(_ mmPerPx: Double) throws {
    guard mmPerPx.isFinite, mmPerPx > 0 else {
        throw GeometryError.invalidInput("mmPerPx doit être un nombre fini strictement positif")
    }
}

private func assertKnownLength(_ mm: Double) throws {
    guard mm.isFinite, mm > 0 else {
        throw GeometryError.invalidInput("la longueur connue doit être strictement positive")
    }
}

/// Calibration par segment de longueur connue.
public func calibrateLine(_ a: Point2D, _ b: Point2D, knownLengthMm: Double) throws -> CalibrationResult {
    try assertKnownLength(knownLengthMm)
    let px = distancePx(a, b)
    guard px > 0 else { throw GeometryError.degenerate("segment de calibration de longueur nulle") }
    return CalibrationResult(a: a, b: b, knownLengthMm: knownLengthMm, mmPerPx: knownLengthMm / px, method: .line)
}

/// Calibration par bille de diamètre connu, à partir de ≥ 3 points de son contour.
/// `a` et `b` reçoivent les extrémités du diamètre horizontal du cercle ajusté.
public func calibrateSphere(edgePoints: [Point2D], diameterMm: Double) throws -> SphereCalibrationResult {
    try assertKnownLength(diameterMm)
    let fit = try fitCircle(edgePoints)
    let c = fit.center
    let r = fit.radiusPx
    let cal = CalibrationResult(
        a: Point2D(x: c.x - r, y: c.y),
        b: Point2D(x: c.x + r, y: c.y),
        knownLengthMm: diameterMm,
        mmPerPx: diameterMm / (2 * r),
        method: .sphere
    )
    return SphereCalibrationResult(calibration: cal, center: c, radiusPx: r, rmsResidualPx: fit.rmsResidualPx)
}

public func pxToMm(_ px: Double, mmPerPx: Double) throws -> Double {
    try assertMmPerPx(mmPerPx)
    return px * mmPerPx
}

public func mmToPx(_ mm: Double, mmPerPx: Double) throws -> Double {
    try assertMmPerPx(mmPerPx)
    return mm / mmPerPx
}

/// Distance en millimètres entre deux points.
public func distanceMm(_ a: Point2D, _ b: Point2D, mmPerPx: Double) throws -> Double {
    try assertMmPerPx(mmPerPx)
    return distancePx(a, b) * mmPerPx
}

/// Angle orienté de `from` vers `to`, dans ]-180°, 180°] ; positif = horaire à l'écran.
public func signedAngleDeg(from: Point2D, to: Point2D) throws -> Double {
    guard norm(from) > 0, norm(to) > 0 else { throw GeometryError.degenerate("vecteur de longueur nulle") }
    let deg = radToDeg(atan2(cross(from, to), dot(from, to)))
    return deg == -180 ? 180 : deg
}

/// Angle non orienté entre deux vecteurs, dans [0°, 180°].
public func angleBetweenVectorsDeg(_ u: Point2D, _ v: Point2D) throws -> Double {
    try abs(signedAngleDeg(from: u, to: v))
}

/// Angle à trois points, au sommet `vertex`, dans [0°, 180°].
public func angle3Deg(_ a: Point2D, vertex: Point2D, _ c: Point2D) throws -> Double {
    try angleBetweenVectorsDeg(a - vertex, c - vertex)
}

/// Angle aigu entre deux droites non orientées, dans [0°, 90°].
public func angleBetweenLinesDeg(_ line1: Line2D, _ line2: Line2D) throws -> Double {
    let d1 = try direction(line1)
    let d2 = try direction(line2)
    let a = try angleBetweenVectorsDeg(d1, d2)
    return a > 90 ? 180 - a : a
}

/// Angle entre deux segments ORIENTÉS, dans [0°, 180°].
public func angleBetweenSegmentsDeg(_ line1: Line2D, _ line2: Line2D) throws -> Double {
    let d1 = try direction(line1)
    let d2 = try direction(line2)
    return try angleBetweenVectorsDeg(d1, d2)
}

/// Aire signée (formule du lacet), en px² ; positive si le parcours est horaire à l'écran.
public func signedPolygonAreaPx2(_ points: [Point2D]) throws -> Double {
    guard points.count >= 3 else { throw GeometryError.invalidInput("au moins 3 sommets requis") }
    let o = points[0]
    var twice = 0.0
    for i in 1..<(points.count - 1) {
        twice += cross(points[i] - o, points[i + 1] - o)
    }
    return twice / 2
}

/// Aire d'un polygone simple, en px².
public func polygonAreaPx2(_ points: [Point2D]) throws -> Double {
    try abs(signedPolygonAreaPx2(points))
}

/// Aire d'un polygone simple, en mm².
public func polygonAreaMm2(_ points: [Point2D], mmPerPx: Double) throws -> Double {
    try assertMmPerPx(mmPerPx)
    let px2 = try polygonAreaPx2(points)
    return px2 * mmPerPx * mmPerPx
}

/// Périmètre d'un polygone fermé, en px.
public func polygonPerimeterPx(_ points: [Point2D]) throws -> Double {
    guard points.count >= 3 else { throw GeometryError.invalidInput("au moins 3 sommets requis") }
    var p = 0.0
    for i in 0..<points.count {
        p += distancePx(points[i], points[(i + 1) % points.count])
    }
    return p
}
