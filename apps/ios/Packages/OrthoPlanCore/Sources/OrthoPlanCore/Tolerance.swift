import Foundation

/// Tolérances contractuelles, identiques à packages/core/src/tolerance.ts.
public let angleToleranceDeg = 0.1
public let lengthToleranceMm = 0.1

/// Arrondi d'affichage : 1 décimale, demi vers le haut (comme Math.round en JS), sans -0.
public func roundForDisplay(_ value: Double) -> Double {
    let r = (value * 10 + 0.5).rounded(.down) / 10
    return r == 0 ? 0 : r
}

public enum MeasurementUnit: String {
    case millimeter = "mm"
    case degree = "°"
    case squareMillimeter = "mm²"
}

/// Formate une mesure (1 décimale, séparateur décimal de la langue).
public func formatMeasurement(_ value: Double, unit: MeasurementUnit, localeIdentifier: String = "fr_CA") -> String {
    let f = NumberFormatter()
    f.locale = Locale(identifier: localeIdentifier)
    f.numberStyle = .decimal
    f.minimumFractionDigits = 1
    f.maximumFractionDigits = 1
    let n = f.string(from: NSNumber(value: roundForDisplay(value))) ?? String(value)
    return unit == .degree ? "\(n)°" : "\(n)\u{00a0}\(unit.rawValue)"
}
