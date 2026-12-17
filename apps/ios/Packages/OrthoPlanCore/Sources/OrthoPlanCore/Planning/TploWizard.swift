import Foundation

// Port Swift de l'assistant TPLO de l'atelier web (apps/web/lib/workshop/wizards.ts) :
// mêmes étapes, mêmes lignes de résultat, mêmes alertes, même lame automatique (D47).
// Validé par packages/core/wizard-cases/ios-parity.json, généré par le code web.

/// Étapes de saisie, dans l'ordre : plateau (crânial puis caudal), axe (éminence puis talus), centre.
public enum TploStep: String, CaseIterable, Codable, Sendable {
    case plateau, axis, center

    public var pointCount: Int { self == .center ? 1 : 2 }
}

public struct TploWizardInput: Equatable, Codable, Sendable {
    public var plateau: [Point2D]
    public var axis: [Point2D]
    public var center: Point2D?
    /// TPA visé en degrés (défaut 5°).
    public var targetTpaDeg: Double
    /// Rayon de lame saisi (mm) ; 0 = automatique.
    public var bladeRadiusMm: Double

    public init(plateau: [Point2D] = [], axis: [Point2D] = [], center: Point2D? = nil, targetTpaDeg: Double = 5, bladeRadiusMm: Double = 0) {
        self.plateau = plateau
        self.axis = axis
        self.center = center
        self.targetTpaDeg = targetTpaDeg
        self.bladeRadiusMm = bladeRadiusMm
    }

    /// Prochaine étape à saisir, ou nil si tous les points sont posés.
    public var nextStep: TploStep? {
        if plateau.count < 2 { return .plateau }
        if axis.count < 2 { return .axis }
        if center == nil { return .center }
        return nil
    }

    public var isComplete: Bool { nextStep == nil }

    /// Ajoute un point à l'étape en cours (sans effet si la saisie est complète).
    public mutating func addPoint(_ p: Point2D) {
        switch nextStep {
        case .plateau: plateau.append(p)
        case .axis: axis.append(p)
        case .center: center = p
        case nil: break
        }
    }

    /// Retire le dernier point posé.
    public mutating func undo() {
        if center != nil { center = nil } else if !axis.isEmpty { axis.removeLast() } else if !plateau.isEmpty { plateau.removeLast() }
    }
}

public enum WizardUnit: String, Codable, Sendable { case deg, mm }

public struct WizardRow: Equatable, Sendable {
    /// Clé identique au web : tpa, targetTpa, rotation, chord, arc, predictedTpa, suggestedBlade.
    public let key: String
    public let value: Double?
    public let unit: WizardUnit
}

public struct TploWizardResult: Equatable, Sendable {
    public let plan: TploPlan
    public let rows: [WizardRow]
    /// Clés identiques au web : noCalibrationChord, tploOffCenter, tpaBelowTarget.
    public let warnings: [String]
    /// Coupe en arc à poser dans l'atelier.
    public let cut: OsteotomyCut
    /// Rotation du fragment proximal autour du centre.
    public let transform: FragmentTransform2D
    /// Interligne qui borne le fragment (le plateau tibial remonté d'une marge) : rien du fémur n'est coupé.
    public let jointLine: [Point2D]

    /// Contour du fragment : arc de lame + tibia proximal jusqu'à l'interligne.
    public func fragment(imageWidthPx: Double, imageHeightPx: Double) throws -> [Point2D] {
        try fragmentPolygon(cut, imageWidthPx: imageWidthPx, imageHeightPx: imageHeightPx, limit: jointLine)
    }

    public func row(_ key: String) -> Double? { rows.first { $0.key == key }?.value }
}

public enum TploWizard {
    /// Lame effective : la valeur saisie, sinon la plus petite lame générique qui englobe le
    /// plateau depuis le centre (nil sans calibration ou si aucune lame générique ne suffit).
    public static func bladeMm(mmPerPx: Double?, center: Point2D, plateau: [Point2D], bladeMm: Double? = nil) -> Double? {
        guard let mmPerPx, plateau.count == 2 else { return nil }
        if let bladeMm, bladeMm > 0 { return bladeMm }
        let reachMm = max(distancePx(center, plateau[0]), distancePx(center, plateau[1])) * mmPerPx
        return pickSize(GenericSizes.tploBladeMm, reachMm, mode: .up)
    }

    /// Rayon (px) de la coupe : rayon de lame si calibré, sinon 1,1 × la portée du plateau.
    public static func arcRadiusPx(mmPerPx: Double?, center: Point2D, plateau: [Point2D], bladeMm: Double? = nil) -> Double {
        if let mmPerPx, let mm = Self.bladeMm(mmPerPx: mmPerPx, center: center, plateau: plateau, bladeMm: bladeMm) {
            return mm / mmPerPx
        }
        return max(distancePx(center, plateau[0]), distancePx(center, plateau[1])) * 1.1
    }

    public static func compute(_ input: TploWizardInput, mmPerPx: Double?) throws -> TploWizardResult {
        guard input.plateau.count == 2, input.axis.count == 2, let center = input.center else {
            throw GeometryError.invalidInput("saisie TPLO incomplète")
        }
        let blade = bladeMm(mmPerPx: mmPerPx, center: center, plateau: input.plateau, bladeMm: input.bladeRadiusMm)
        let r = try planTploRotation(TploPlanInput(
            tibialPlateau: Line2D(input.plateau[0], input.plateau[1]),
            mechanicalAxis: Line2D(input.axis[0], input.axis[1]),
            osteotomyCenter: center,
            targetTpaDeg: input.targetTpaDeg,
            bladeRadiusMm: blade
        ))
        var warnings: [String] = []
        if mmPerPx == nil { warnings.append("noCalibrationChord") }
        if abs(r.predictedTpaDeg - r.targetTpaDeg) > 2 { warnings.append("tploOffCenter") }
        if r.tpaDeg < r.targetTpaDeg { warnings.append("tpaBelowTarget") }
        let rows = [
            WizardRow(key: "tpa", value: r.tpaDeg, unit: .deg),
            WizardRow(key: "targetTpa", value: r.targetTpaDeg, unit: .deg),
            WizardRow(key: "rotation", value: abs(r.rotationDeg), unit: .deg),
            WizardRow(key: "chord", value: r.chordMm, unit: .mm),
            WizardRow(key: "arc", value: r.arcMm, unit: .mm),
            WizardRow(key: "predictedTpa", value: r.predictedTpaDeg, unit: .deg),
            WizardRow(key: "suggestedBlade", value: bladeMm(mmPerPx: mmPerPx, center: center, plateau: input.plateau), unit: .mm),
        ]
        let cut = tploBladeCut(
            center,
            radiusPx: arcRadiusPx(mmPerPx: mmPerPx, center: center, plateau: input.plateau, bladeMm: input.bladeRadiusMm),
            plateau: input.plateau,
            axis: input.axis
        )
        return TploWizardResult(
            plan: r, rows: rows, warnings: warnings, cut: cut, transform: r.transform, jointLine: tploJointLine(input.plateau, cut: cut)
        )
    }
}
