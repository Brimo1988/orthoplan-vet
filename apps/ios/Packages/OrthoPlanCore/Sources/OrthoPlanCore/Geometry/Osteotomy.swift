import Foundation

// Port Swift de packages/core/src/osteotomy.ts et de arcCutToward (apps/web/lib/workshop/osteotomy.ts).
// Coordonnées en pixels de l'image originale (y vers le bas). « Gauche » d'une droite a→b désigne
// le côté situé à gauche À L'ÉCRAN quand on la parcourt de a vers b.

public enum LineSide: String, Codable, Sendable { case left, right, on }

/// Coupe d'ostéotomie : polygone libre, ligne (côté conservé) ou arc (TPLO/CBLO).
public enum OsteotomyCut: Equatable, Sendable {
    case polygon([Point2D])
    case line(a: Point2D, b: Point2D, keepSide: LineSide)
    /// Arc parcouru en sens horaire de `startDeg` à `endDeg`.
    case arc(center: Point2D, radiusPx: Double, startDeg: Double, endDeg: Double)
}

/// Côté d'un point par rapport à la droite orientée a→b.
public func lineSide(_ a: Point2D, _ b: Point2D, _ p: Point2D) -> LineSide {
    let c = cross(b - a, p - a)
    if abs(c) < 1e-9 { return .on }
    return c < 0 ? .left : .right
}

/// Point dans un polygone (règle pair-impair).
public func pointInPolygon(_ p: Point2D, _ polygon: [Point2D]) -> Bool {
    var inside = false
    var j = polygon.count - 1
    for i in 0..<polygon.count {
        let pi = polygon[i], pj = polygon[j]
        if (pi.y > p.y) != (pj.y > p.y) {
            let xCross = (pj.x - pi.x) * (p.y - pi.y) / (pj.y - pi.y) + pi.x
            if p.x < xCross { inside.toggle() }
        }
        j = i
    }
    return inside
}

/// Découpe de Sutherland-Hodgman d'un polygone par le demi-plan `keepSide` de la droite a→b.
public func clipPolygonByLine(_ polygon: [Point2D], _ a: Point2D, _ b: Point2D, keepSide: LineSide) throws -> [Point2D] {
    let d = b - a
    guard norm(d) > 0 else { throw GeometryError.degenerate("ligne de coupe définie par deux points confondus") }
    let sgn: Double = keepSide == .left ? -1 : 1
    func value(_ p: Point2D) -> Double { sgn * cross(d, p - a) }
    func lerp(_ p: Point2D, _ q: Point2D, _ t: Double) -> Point2D { Point2D(x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t) }
    var out: [Point2D] = []
    for i in 0..<polygon.count {
        let cur = polygon[i]
        let prev = polygon[(i + polygon.count - 1) % polygon.count]
        let vc = value(cur), vp = value(prev)
        if vc >= 0 {
            if vp < 0 { out.append(lerp(prev, cur, vp / (vp - vc))) }
            out.append(cur)
        } else if vp >= 0 {
            out.append(lerp(prev, cur, vp / (vp - vc)))
        }
    }
    return out
}

/// Étendue angulaire (degrés, dans ]0°, 360°]) parcourue en sens horaire de `startDeg` à `endDeg`.
public func arcSweepDeg(_ startDeg: Double, _ endDeg: Double) -> Double {
    var s = (endDeg - startDeg).truncatingRemainder(dividingBy: 360)
    if s <= 0 { s += 360 }
    return s
}

/// Contour fermé du fragment (pixels image), identique à `fragmentPolygon` côté web. Pour une
/// coupe en arc, `limit` est l'interligne articulaire (TPLO) : voir `limitedBladeArc`.
public func fragmentPolygon(_ cut: OsteotomyCut, imageWidthPx: Double, imageHeightPx: Double, arcSegments: Int = 72, limit: [Point2D]? = nil) throws -> [Point2D] {
    switch cut {
    case let .polygon(points):
        guard points.count >= 3 else { throw GeometryError.invalidInput("un fragment polygonal exige au moins 3 points") }
        return points
    case let .line(a, b, keepSide):
        let rect = [
            Point2D(x: 0, y: 0), Point2D(x: imageWidthPx, y: 0),
            Point2D(x: imageWidthPx, y: imageHeightPx), Point2D(x: 0, y: imageHeightPx),
        ]
        return try clipPolygonByLine(rect, a, b, keepSide: keepSide)
    case let .arc(center, radiusPx, startDeg, endDeg):
        guard radiusPx > 0 else { throw GeometryError.invalidInput("le rayon de l'arc doit être strictement positif") }
        var from = startDeg
        var sweep = arcSweepDeg(startDeg, endDeg)
        if let limit, limit.count == 2,
           let span = limitedBladeArc(center: center, radiusPx: radiusPx, startDeg: startDeg, endDeg: endDeg, a: limit[0], b: limit[1]) {
            from = span.startDeg
            sweep = span.sweepDeg
        }
        let n = max(2, Int((Double(arcSegments) * sweep / 360).rounded(.up)))
        return (0...n).map { i in
            let t = degToRad(from + sweep * Double(i) / Double(n))
            return Point2D(x: center.x + radiusPx * cos(t), y: center.y + radiusPx * sin(t))
        }
    }
}

/// Coupe TPLO limitée par l'interligne (D61) : la partie du cercle de la lame du côté du tibia
/// (celui du milieu de l'arc), d'un bord à l'autre de l'interligne. Le fragment est tout le disque
/// sous l'interligne (tête du tibia crâniale et caudale), rien au-delà (fémur). Identique au web.
public func limitedBladeArc(center: Point2D, radiusPx: Double, startDeg: Double, endDeg: Double, a: Point2D, b: Point2D) -> (startDeg: Double, sweepDeg: Double)? {
    guard radiusPx > 0 else { return nil }
    let dx = b.x - a.x, dy = b.y - a.y
    let len = (dx * dx + dy * dy).squareRoot()
    guard len > 1e-9 else { return nil }
    let mid = degToRad(startDeg + arcSweepDeg(startDeg, endDeg) / 2)
    let midPt = Point2D(x: center.x + radiusPx * cos(mid), y: center.y + radiusPx * sin(mid))
    var nx = -dy / len, ny = dx / len
    let m = (midPt.x - a.x) * nx + (midPt.y - a.y) * ny
    guard abs(m) >= 1e-9 else { return nil }
    if m < 0 { nx = -nx; ny = -ny }
    let sc = (center.x - a.x) * nx + (center.y - a.y) * ny
    let ratio = -sc / radiusPx
    if ratio <= -1 { return (0, 360) }
    let half = acos(min(1, ratio)) * 180 / .pi
    let axis = atan2(ny, nx) * 180 / .pi
    return (axis - half, 2 * half)
}

/// Angle (degrés) d'un point vu depuis un centre, convention horaire du plan.
public func bearingDeg(_ center: Point2D, _ p: Point2D) -> Double {
    normalizeDeg180(radToDeg(atan2(p.y - center.y, p.x - center.x)))
}

/// Coupe en arc centrée sur `center`, englobant `toward` sur `sweepDeg` degrés.
public func arcCutToward(_ center: Point2D, radiusPx: Double, toward: Point2D, sweepDeg: Double = 220) -> OsteotomyCut {
    let mid = radToDeg(atan2(toward.y - center.y, toward.x - center.x))
    return .arc(
        center: center,
        radiusPx: radiusPx,
        startDeg: normalizeDeg180(mid - sweepDeg / 2),
        endDeg: normalizeDeg180(mid + sweepDeg / 2)
    )
}

/// Lame de scie TPLO (D60) : demi-cercle (180°) dont la corde est parallèle au plateau
/// et passe par le centre ; l'arc est du côté distal (point de l'axe le plus éloigné du centre,
/// sinon vers le bas de l'image). Port de tploBladeCut (apps/web/lib/workshop/osteotomy.ts).
public func tploBladeCut(_ center: Point2D, radiusPx: Double, plateau: [Point2D]?, axis: [Point2D]?) -> OsteotomyCut {
    var dx = 0.0, dy = 1.0
    if let axis, axis.count == 2 {
        let d0 = hypot(axis[0].x - center.x, axis[0].y - center.y)
        let d1 = hypot(axis[1].x - center.x, axis[1].y - center.y)
        let far = d0 > d1 ? axis[0] : axis[1]
        let fx = far.x - center.x, fy = far.y - center.y
        if hypot(fx, fy) > 1e-6 { dx = fx; dy = fy }
    }
    var mid = radToDeg(atan2(dy, dx))
    if let plateau, plateau.count == 2 {
        let a = radToDeg(atan2(plateau[1].y - plateau[0].y, plateau[1].x - plateau[0].x))
        let n1 = a + 90
        let dot = cos(n1 * .pi / 180) * dx + sin(n1 * .pi / 180) * dy
        mid = dot >= 0 ? n1 : a - 90
    }
    return .arc(
        center: center,
        radiusPx: radiusPx,
        startDeg: normalizeDeg180(mid - 90),
        endDeg: normalizeDeg180(mid + 90)
    )
}

/// Marge de l'interligne au-dessus du plateau, en fraction du rayon de lame (D63).
public let jointLineMargin = 0.12

/// Interligne TPLO : le plateau remonté de `jointLineMargin`·r côté proximal (opposé à l'arc),
/// pour garder le bombement caudal du plateau dans le fragment.
public func tploJointLine(_ plateau: [Point2D], cut: OsteotomyCut) -> [Point2D] {
    guard plateau.count == 2, case let .arc(_, radiusPx, startDeg, _) = cut else { return plateau }
    let mid = (startDeg + 90) * .pi / 180
    let m = jointLineMargin * radiusPx
    let ux = -cos(mid) * m, uy = -sin(mid) * m
    return plateau.map { Point2D(x: $0.x + ux, y: $0.y + uy) }
}

public enum SizePickMode: Sendable { case nearest, up }

/// Sélectionne une taille dans une liste : la plus proche, ou la plus petite ≥ valeur (« up »).
public func pickSize(_ sizes: [Double], _ value: Double, mode: SizePickMode = .nearest) -> Double? {
    let sorted = sizes.filter(\.isFinite).sorted()
    guard !sorted.isEmpty, value.isFinite else { return nil }
    switch mode {
    case .up: return sorted.first { $0 >= value - 1e-9 }
    case .nearest: return sorted.reduce(sorted[0]) { abs($1 - value) < abs($0 - value) ? $1 : $0 }
    }
}

/// Tailles GÉNÉRIQUES (aucune donnée fabricant), identiques à `GENERIC_SIZES` côté web.
public enum GenericSizes {
    public static let tploBladeMm: [Double] = [12, 15, 18, 21, 24, 27, 30, 33]
    public static let ttaCageMm: [Double] = stride(from: 3.0, through: 15.0, by: 1.5).map { $0 }
    public static let thrCupMm: [Double] = stride(from: 14.0, through: 32.0, by: 2.0).map { $0 }
}
