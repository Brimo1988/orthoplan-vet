import Foundation

// Port Swift de packages/core/src/circle.ts (mêmes étapes, mêmes seuils).

public struct Circle2D: Equatable, Sendable {
    public var center: Point2D
    public var radiusPx: Double
}

public struct CircleFit: Equatable, Sendable {
    public var center: Point2D
    public var radiusPx: Double
    /// Écart quadratique moyen des points au cercle ajusté (px).
    public var rmsResidualPx: Double
}

/// Cercle circonscrit à trois points ; lève `.degenerate` si les points sont alignés ou confondus.
public func circleFrom3Points(_ a: Point2D, _ b: Point2D, _ c: Point2D) throws -> Circle2D {
    let ab = b - a
    let ac = c - a
    let d = 2 * cross(ab, ac)
    let scaleRef = norm(ab) * norm(ac)
    guard scaleRef > 0, abs(d) > 1e-12 * scaleRef else {
        throw GeometryError.degenerate("points alignés ou confondus : aucun cercle unique")
    }
    let ab2 = dot(ab, ab)
    let ac2 = dot(ac, ac)
    let u = Point2D(x: (ab2 * ac.y - ac2 * ab.y) / d, y: (ac2 * ab.x - ab2 * ac.x) / d)
    return Circle2D(center: a + u, radiusPx: norm(u))
}

/// Système 3×3 par élimination de Gauss avec pivot partiel ; nil si singulier.
private func solve3(_ m: [[Double]], _ rhs: [Double]) -> [Double]? {
    var a = (0..<3).map { m[$0] + [rhs[$0]] }
    for col in 0..<3 {
        var piv = col
        for r in (col + 1)..<3 where abs(a[r][col]) > abs(a[piv][col]) {
            piv = r
        }
        if abs(a[piv][col]) < 1e-300 { return nil }
        a.swapAt(col, piv)
        for r in (col + 1)..<3 {
            let f = a[r][col] / a[col][col]
            for k in col..<4 {
                a[r][k] -= f * a[col][k]
            }
        }
    }
    var x = [0.0, 0.0, 0.0]
    for r in stride(from: 2, through: 0, by: -1) {
        var s = a[r][3]
        for k in (r + 1)..<3 {
            s -= a[r][k] * x[k]
        }
        x[r] = s / a[r][r]
    }
    return x
}

/// Ajustement d'un cercle par moindres carrés géométriques (Kåsa puis Gauss-Newton).
public func fitCircle(_ points: [Point2D]) throws -> CircleFit {
    let n = Double(points.count)
    guard points.count >= 3 else { throw GeometryError.invalidInput("au moins 3 points requis") }

    // 1. Kåsa centré
    var mx = 0.0
    var my = 0.0
    for p in points {
        mx += p.x
        my += p.y
    }
    mx /= n
    my /= n
    var suu = 0.0, svv = 0.0, suv = 0.0, suuu = 0.0, svvv = 0.0, suvv = 0.0, svuu = 0.0
    for p in points {
        let u = p.x - mx
        let v = p.y - my
        suu += u * u
        svv += v * v
        suv += u * v
        suuu += u * u * u
        svvv += v * v * v
        suvv += u * v * v
        svuu += v * u * u
    }
    let det = suu * svv - suv * suv
    let spread = suu + svv
    guard spread > 0, det > 1e-12 * spread * spread else {
        throw GeometryError.degenerate("points alignés ou confondus : aucun cercle ajustable")
    }
    let bu = (suuu + suvv) / 2
    let bv = (svvv + svuu) / 2
    var cx = (bu * svv - bv * suv) / det
    var cy = (bv * suu - bu * suv) / det
    var r = (cx * cx + cy * cy + spread / n).squareRoot()
    cx += mx
    cy += my

    // 2. Gauss-Newton géométrique
    let tol = 1e-12 * max(1, r)
    for _ in 0..<100 {
        var jtj = [[0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]]
        var jtr = [0.0, 0.0, 0.0]
        for p in points {
            let dx = p.x - cx
            let dy = p.y - cy
            let d = hypot(dx, dy)
            if d == 0 { continue }
            let j = [-dx / d, -dy / d, -1.0]
            let res = d - r
            for i in 0..<3 {
                jtr[i] += j[i] * res
                for k in 0..<3 {
                    jtj[i][k] += j[i] * j[k]
                }
            }
        }
        guard let step = solve3(jtj, jtr.map { -$0 }) else { break }
        cx += step[0]
        cy += step[1]
        r += step[2]
        if (step[0] * step[0] + step[1] * step[1] + step[2] * step[2]).squareRoot() < tol { break }
    }
    r = abs(r)

    let center = Point2D(x: cx, y: cy)
    var ss = 0.0
    for p in points {
        let e = distancePx(p, center) - r
        ss += e * e
    }
    return CircleFit(center: center, radiusPx: r, rmsResidualPx: (ss / n).squareRoot())
}
