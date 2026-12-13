import Foundation

// Port Swift de packages/implants/src/placement.ts : pose d'un implant à l'échelle et
// détection des chevauchements (enveloppes convexes, axe séparateur).

/// Position d'un implant posé (pixels image), rotation horaire en degrés, retournement.
public struct ImplantPose: Equatable, Codable, Sendable {
    public var position: Point2D
    public var rotationDeg: Double
    public var flipped: Bool

    public init(position: Point2D, rotationDeg: Double = 0, flipped: Bool = false) {
        self.position = position
        self.rotationDeg = rotationDeg
        self.flipped = flipped
    }
}

public struct PlacedHole: Equatable, Sendable {
    public let center: Point2D
    public let radiusPx: Double
}

/// Forme placée en pixels image.
public struct PlacedShape: Equatable, Sendable {
    public let outline: [Point2D]
    public let holes: [PlacedHole]
    public let details: [[Point2D]]
}

public enum PlacementError: Error, Equatable { case calibrationRequired }

/// Point local de la forme (mm, x = grand axe) → pixels image.
public func localToImage(_ p: Point2D, pose: ImplantPose, mmPerPx: Double) throws -> Point2D {
    guard mmPerPx > 0 else { throw PlacementError.calibrationRequired }
    let y = pose.flipped ? -p.y : p.y
    let t = degToRad(pose.rotationDeg)
    let c = cos(t), s = sin(t)
    return Point2D(
        x: pose.position.x + (p.x * c - y * s) / mmPerPx,
        y: pose.position.y + (p.x * s + y * c) / mmPerPx
    )
}

/// Place la forme précalculée du catalogue (mm) à la pose donnée.
public func placeShape(_ shape: ImplantShape, pose: ImplantPose, mmPerPx: Double) throws -> PlacedShape {
    func f(_ a: [Double]) throws -> Point2D { try localToImage(Point2D(x: a[0], y: a[1]), pose: pose, mmPerPx: mmPerPx) }
    return PlacedShape(
        outline: try shape.outline.filter { $0.count >= 2 }.map(f),
        holes: try shape.holes.filter { $0.count >= 3 }.map { PlacedHole(center: try f($0), radiusPx: $0[2] / mmPerPx) },
        details: try shape.details.map { try $0.filter { $0.count >= 2 }.map(f) }
    )
}

/// Angle (degrés, sens horaire) qui oriente le grand axe vers `target`, arrondi au dixième.
public func rotationToward(_ position: Point2D, _ target: Point2D) -> Double {
    (radToDeg(atan2(target.y - position.y, target.x - position.x)) * 10).rounded() / 10
}

/// Enveloppe convexe (chaîne monotone d'Andrew), même ordre que le web.
public func convexHull(_ points: [Point2D]) -> [Point2D] {
    let pts = points.sorted { $0.x != $1.x ? $0.x < $1.x : $0.y < $1.y }
    if pts.count <= 2 { return pts }
    func turn(_ o: Point2D, _ a: Point2D, _ b: Point2D) -> Double { (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x) }
    var lower: [Point2D] = []
    for p in pts {
        while lower.count >= 2, turn(lower[lower.count - 2], lower[lower.count - 1], p) <= 0 { lower.removeLast() }
        lower.append(p)
    }
    var upper: [Point2D] = []
    for p in pts.reversed() {
        while upper.count >= 2, turn(upper[upper.count - 2], upper[upper.count - 1], p) <= 0 { upper.removeLast() }
        upper.append(p)
    }
    return Array(lower.dropLast()) + Array(upper.dropLast())
}

/// Chevauchement de deux polygones convexes ; un simple contact (< epsilon) ne compte pas.
public func convexOverlap(_ a: [Point2D], _ b: [Point2D], epsilon: Double = 1e-6) -> Bool {
    func project(_ poly: [Point2D], _ axis: Point2D) -> (Double, Double) {
        var lo = Double.infinity, hi = -Double.infinity
        for p in poly {
            let d = dot(p, axis)
            lo = min(lo, d); hi = max(hi, d)
        }
        return (lo, hi)
    }
    for poly in [a, b] {
        for i in 0..<poly.count {
            let p = poly[i], q = poly[(i + 1) % poly.count]
            let axis = Point2D(x: q.y - p.y, y: p.x - q.x)
            let len = norm(axis)
            if len == 0 { continue }
            let n = Point2D(x: axis.x / len, y: axis.y / len)
            let (amin, amax) = project(a, n)
            let (bmin, bmax) = project(b, n)
            if amax - bmin <= epsilon || bmax - amin <= epsilon { return false }
        }
    }
    return true
}

public struct ImplantFootprint: Sendable {
    public let id: String
    public let hull: [Point2D]
    public init(id: String, hull: [Point2D]) { self.id = id; self.hull = hull }
}

/// Paires d'implants qui se chevauchent : signale un conflit probable, sans remplacer
/// l'appréciation du chirurgien.
public func findCollisions(_ items: [ImplantFootprint]) -> [[String]] {
    var out: [[String]] = []
    for i in items.indices {
        for j in items.indices where j > i {
            if convexOverlap(items[i].hull, items[j].hull) { out.append([items[i].id, items[j].id]) }
        }
    }
    return out
}

extension ImplantCatalog {
    public func implant(id: String) -> Implant? { implants.first { $0.id == id } }

    public func size(implantId: String, sizeId: String) -> ImplantSize? {
        implant(id: implantId)?.sizes.first { $0.id == sizeId }
    }
}
