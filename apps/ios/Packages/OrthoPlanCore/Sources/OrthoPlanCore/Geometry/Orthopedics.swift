import Foundation

// Port Swift de packages/core/src/cora.ts et tplo.ts. Voir les commentaires TypeScript pour les
// définitions cliniques (méthode de Paley pour le CORA, méthode de Slocum pour le TPA).

// MARK: - CORA

public struct CoraResult: Equatable, Sendable {
    /// Intersection des deux axes (px).
    public var point: Point2D
    /// Amplitude de l'angulation, dans [0°, 180°[.
    public var angulationDeg: Double
    /// Angulation orientée de l'axe proximal vers l'axe distal ; positive = horaire à l'écran.
    public var signedAngulationDeg: Double
    /// Direction unitaire de la bissectrice transverse (tBL).
    public var transverseBisector: Point2D
}

/// CORA à partir des axes proximal et distal, tracés tous deux de proximal à distal.
/// Renvoie nil si les axes sont parallèles (translation pure, pas d'angulation).
public func cora(proximalAxis: Line2D, distalAxis: Line2D) throws -> CoraResult? {
    let u = try direction(proximalAxis)
    let v = try direction(distalAxis)
    guard let hit = try lineIntersection(proximalAxis, distalAxis) else { return nil }
    let signed = try signedAngleDeg(from: u, to: v)
    let uu = try unit(u)
    let vv = try unit(v)
    let bisector = try unit(perp(uu + vv))
    return CoraResult(
        point: hit.point,
        angulationDeg: abs(signed),
        signedAngulationDeg: signed,
        transverseBisector: bisector
    )
}

// MARK: - TPA et TPLO

/// Remet dans l'ordre attendu les repères posés à l'écran, quel que soit l'ordre des touchers
/// (identique au web) : axe [proximal, distal], le bout proximal étant le plus proche du plateau ;
/// plateau [crânial, caudal], le point caudal étant le plus distal le long de l'axe (TPA ≥ 0).
public func orientTploLandmarks(plateau: [Point2D], axis: [Point2D]) -> (plateau: [Point2D], axis: [Point2D]) {
    guard plateau.count == 2, axis.count == 2 else { return (plateau, axis) }
    let mid = midpoint(plateau[0], plateau[1])
    let ax = distancePx(axis[0], mid) <= distancePx(axis[1], mid) ? [axis[0], axis[1]] : [axis[1], axis[0]]
    let along = dot(plateau[1] - plateau[0], ax[1] - ax[0])
    let pl = along >= 0 ? [plateau[0], plateau[1]] : [plateau[1], plateau[0]]
    return (pl, ax)
}

/// TPA signé, dans [-90°, 90°].
/// - Parameters:
///   - tibialPlateau: (point crânial, point caudal) du plateau tibial médial.
///   - mechanicalAxis: (éminence intercondylienne, centre du talus).
public func tibialPlateauAngleDeg(tibialPlateau: Line2D, mechanicalAxis: Line2D) throws -> Double {
    let axisDir = try direction(mechanicalAxis)
    let d = try unit(axisDir)
    let v = try direction(tibialPlateau)
    let along = dot(v, d)
    let across = abs(cross(v, d))
    return radToDeg(atan2(along, across))
}

/// Corde (mm) d'une rotation de `rotationDeg` sur un rayon `radiusMm` : 2·R·sin(Δ/2).
public func rotationChordMm(rotationDeg: Double, radiusMm: Double) throws -> Double {
    guard radiusMm.isFinite, radiusMm > 0 else {
        throw GeometryError.invalidInput("le rayon de lame doit être strictement positif")
    }
    return 2 * radiusMm * sin(degToRad(abs(rotationDeg)) / 2)
}

/// Longueur d'arc (mm) d'une rotation de `rotationDeg` sur un rayon `radiusMm`.
public func rotationArcMm(rotationDeg: Double, radiusMm: Double) throws -> Double {
    guard radiusMm.isFinite, radiusMm > 0 else {
        throw GeometryError.invalidInput("le rayon de lame doit être strictement positif")
    }
    return radiusMm * degToRad(abs(rotationDeg))
}

public struct TploPlanInput: Equatable, Sendable {
    public var tibialPlateau: Line2D
    public var mechanicalAxis: Line2D
    public var osteotomyCenter: Point2D
    public var targetTpaDeg: Double?
    public var bladeRadiusMm: Double?
    /// Résout la rotation pour que le TPA mesuré sur l'axe postopératoire (éminence tournée) soit la cible.
    public var compensateEminence: Bool

    public init(
        tibialPlateau: Line2D,
        mechanicalAxis: Line2D,
        osteotomyCenter: Point2D,
        targetTpaDeg: Double? = nil,
        bladeRadiusMm: Double? = nil,
        compensateEminence: Bool = false
    ) {
        self.compensateEminence = compensateEminence
        self.tibialPlateau = tibialPlateau
        self.mechanicalAxis = mechanicalAxis
        self.osteotomyCenter = osteotomyCenter
        self.targetTpaDeg = targetTpaDeg
        self.bladeRadiusMm = bladeRadiusMm
    }
}

public struct TploPlan: Equatable, Sendable {
    public var tpaDeg: Double
    public var targetTpaDeg: Double
    public var correctionDeg: Double
    /// Rotation signée du fragment proximal (positive = horaire à l'écran).
    public var rotationDeg: Double
    public var transform: FragmentTransform2D
    public var rotatedPlateau: Line2D
    /// TPA du plateau tourné sur l'axe préopératoire (= cible en méthode classique).
    public var resultingTpaDeg: Double
    /// Rotation de la méthode classique (Δ = TPA − cible), signée.
    public var classicRotationDeg: Double
    /// Vrai si la rotation compense le déplacement de l'éminence.
    public var eminenceCompensated: Bool
    /// TPA prédit avec l'éminence déplacée avec le fragment proximal.
    public var predictedTpaDeg: Double
    public var chordMm: Double?
    public var arcMm: Double?
}

/// Sécante depuis la rotation classique (identique au web) ; nil si non trouvée ou à plus de 30°.
func solveTploRotation(_ f: (Double) -> Double, target: Double, start: Double) -> Double? {
    var x0 = start
    var f0 = f(x0) - target
    if abs(f0) < 1e-10 { return x0 }
    var x1 = start + (start >= 0 ? 1 : -1)
    var f1 = f(x1) - target
    for _ in 0..<40 {
        if abs(f1) < 1e-10 { break }
        let den = f1 - f0
        if abs(den) < 1e-14 { return nil }
        let x2 = x1 - f1 * (x1 - x0) / den
        x0 = x1
        f0 = f1
        x1 = x2
        f1 = f(x1) - target
    }
    if !x1.isFinite || !(abs(f1) <= 1e-6) || abs(x1 - start) > 30 { return nil }
    return x1
}

/// Planifie la rotation TPLO pour atteindre le TPA cible (défaut 5°).
public func planTploRotation(_ input: TploPlanInput) throws -> TploPlan {
    let target = input.targetTpaDeg ?? 5
    guard target.isFinite, target > -90, target < 90 else {
        throw GeometryError.invalidInput("TPA cible hors de ]-90°, 90°[")
    }
    let tpa = try tibialPlateauAngleDeg(tibialPlateau: input.tibialPlateau, mechanicalAxis: input.mechanicalAxis)

    let plateauDir = try direction(input.tibialPlateau)
    let axisDir = try direction(input.mechanicalAxis)
    let side = cross(plateauDir, axisDir)
    guard side != 0 else { throw GeometryError.degenerate("plateau tibial parallèle à l'axe fonctionnel") }
    let s: Double = side > 0 ? 1 : -1
    let correction = tpa - target
    let classic = correction == 0 ? 0 : -s * correction
    var rotationDeg = classic
    var compensated = false
    if input.compensateEminence, correction != 0 {
        let p = input.tibialPlateau, e = input.mechanicalAxis.a, talus = input.mechanicalAxis.b
        let predictedAt: (Double) -> Double = { deg in
            let m = rotationAbout(input.osteotomyCenter, deg: deg)
            return (try? tibialPlateauAngleDeg(
                tibialPlateau: Line2D(applyToPoint(m, p.a), applyToPoint(m, p.b)),
                mechanicalAxis: Line2D(applyToPoint(m, e), talus)
            )) ?? .nan
        }
        if let solved = solveTploRotation(predictedAt, target: target, start: classic) {
            rotationDeg = solved
            compensated = true
        }
    }

    let m = rotationAbout(input.osteotomyCenter, deg: rotationDeg)
    let rotatedPlateau = Line2D(applyToPoint(m, input.tibialPlateau.a), applyToPoint(m, input.tibialPlateau.b))
    let rotatedEminence = applyToPoint(m, input.mechanicalAxis.a)

    var chord: Double? = nil
    var arc: Double? = nil
    if let r = input.bladeRadiusMm {
        chord = try rotationChordMm(rotationDeg: rotationDeg, radiusMm: r)
        arc = try rotationArcMm(rotationDeg: rotationDeg, radiusMm: r)
    }
    let resulting = try tibialPlateauAngleDeg(tibialPlateau: rotatedPlateau, mechanicalAxis: input.mechanicalAxis)
    let predicted = try tibialPlateauAngleDeg(
        tibialPlateau: rotatedPlateau,
        mechanicalAxis: Line2D(rotatedEminence, input.mechanicalAxis.b)
    )
    return TploPlan(
        tpaDeg: tpa,
        targetTpaDeg: target,
        correctionDeg: correction,
        rotationDeg: rotationDeg,
        transform: FragmentTransform2D(pivot: input.osteotomyCenter, rotationDeg: rotationDeg, translation: Point2D(x: 0, y: 0)),
        rotatedPlateau: rotatedPlateau,
        resultingTpaDeg: resulting,
        classicRotationDeg: classic,
        eminenceCompensated: compensated,
        predictedTpaDeg: predicted,
        chordMm: chord,
        arcMm: arc
    )
}
