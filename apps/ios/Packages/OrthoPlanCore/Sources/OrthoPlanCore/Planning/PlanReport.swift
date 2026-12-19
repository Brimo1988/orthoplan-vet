import Foundation

// Contenu de la fiche de planification, partagé par l'écran « Résultats » et le PDF iOS :
// mêmes libellés que le web (messages/fr.json), avertissement clinique toujours présent.

public struct ReportLine: Equatable, Sendable {
    public let label: String
    public let value: String
}

public struct ReportSection: Equatable, Sendable {
    public let title: String
    public let lines: [ReportLine]
}

public struct PlanReport: Equatable, Sendable {
    public static let disclaimer = "Outil d'aide à la planification. Les mesures et recommandations doivent être vérifiées par le chirurgien responsable, qui demeure seul responsable de la décision clinique."
    public static let implantDisclaimer = "Formes et tailles génériques, indicatives : elles aident à estimer une taille et ne remplacent ni les gabarits du fabricant ni le jugement du chirurgien."

    public static let rowLabels: [String: String] = [
        "tpa": "Angle du plateau tibial (TPA)",
        "targetTpa": "TPA visé",
        "rotation": "Rotation",
        "chord": "Déplacement le long de la coupe (corde)",
        "arc": "Longueur d'arc",
        "predictedTpa": "TPA prévu",
        "suggestedBlade": "Lame suggérée",
    ]

    public static let warningLabels: [String: String] = [
        "noCalibrationChord": "Sans calibration, la corde et l'arc ne peuvent pas être calculés en millimètres.",
        "bladeEnlarged": "La lame choisie ne couvrait pas tout le plateau : elle est agrandie pour couper toute la tête tibiale.",
        "bladeCapped": "La lame choisie dépasse largement la tête tibiale (vérifiez la calibration) : la coupe est limitée à la tête du tibia.",
        "tploOffCenter": "Le centre est loin de l'intersection plateau/axe : le TPA prévu s'écarte de la cible.",
        "tpaBelowTarget": "Le TPA mesuré est déjà inférieur à la cible.",
    ]

    public let title: String
    public let sections: [ReportSection]
    public let warnings: [String]
    public let disclaimer: String

    public init(case c: LocalCase, catalog: ImplantCatalog?, generatedAt: Date = Date()) {
        title = c.title.isEmpty ? "Planification" : c.title
        var sections: [ReportSection] = []

        let dateFormatter = DateFormatter()
        dateFormatter.locale = Locale(identifier: "fr_CA")
        dateFormatter.dateStyle = .long
        dateFormatter.timeStyle = .short
        var patient: [ReportLine] = []
        if !c.patientName.isEmpty { patient.append(ReportLine(label: "Patient", value: c.patientName)) }
        patient.append(ReportLine(label: "Espèce", value: c.species == .dog ? "Chien" : "Chat"))
        if let w = c.weightKg { patient.append(ReportLine(label: "Poids", value: Self.number(w) + "\u{00a0}kg")) }
        patient.append(ReportLine(label: "Côté", value: c.laterality == .left ? "Gauche" : "Droit"))
        patient.append(ReportLine(label: "Fiche générée le", value: dateFormatter.string(from: generatedAt)))
        sections.append(ReportSection(title: "Cas", lines: patient))

        if let cal = c.calibration, let mmPerPx = cal.mmPerPx {
            sections.append(ReportSection(title: "Calibration", lines: [
                ReportLine(label: "Longueur de référence", value: formatMeasurement(cal.knownLengthMm, unit: .millimeter)),
                ReportLine(label: "Échelle", value: Self.number(mmPerPx, digits: 4) + "\u{00a0}mm/px"),
            ]))
        } else {
            sections.append(ReportSection(title: "Calibration", lines: [ReportLine(label: "Statut", value: "Non calibrée")]))
        }

        var warnings: [String] = []
        if let r = c.tploResult {
            let lines = r.rows.map { row -> ReportLine in
                let label = Self.rowLabels[row.key] ?? row.key
                guard let v = row.value else { return ReportLine(label: label, value: "—") }
                return ReportLine(label: label, value: formatMeasurement(v, unit: row.unit == .deg ? .degree : .millimeter))
            }
            sections.append(ReportSection(title: "TPLO", lines: lines))
            warnings += r.warnings.compactMap { Self.warningLabels[$0] }
        }

        if !c.implants.isEmpty {
            let collisions = catalog.map { c.placedImplants(catalog: $0).collisions } ?? []
            let lines = c.implants.map { i in
                ReportLine(label: i.name, value: i.sizeLabel + (collisions.contains(i.id) ? " — chevauchement" : ""))
            }
            sections.append(ReportSection(title: "Implants (génériques)", lines: lines))
            if !collisions.isEmpty { warnings.append("Des implants se chevauchent : vérifiez leur position.") }
            warnings.append(Self.implantDisclaimer)
        }

        if let credit = c.imageCredit { sections.append(ReportSection(title: "Image", lines: [ReportLine(label: "Crédit", value: credit)])) }

        if !c.notes.isEmpty { sections.append(ReportSection(title: "Notes", lines: [ReportLine(label: "", value: c.notes)])) }

        self.sections = sections
        self.warnings = warnings
        disclaimer = Self.disclaimer
    }

    static func number(_ v: Double, digits: Int = 1) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "fr_CA")
        f.numberStyle = .decimal
        f.minimumFractionDigits = 0
        f.maximumFractionDigits = digits
        return f.string(from: NSNumber(value: v)) ?? String(v)
    }

    /// Texte brut (partage, presse-papiers, test).
    public var plainText: String {
        var out = [title, ""]
        for s in sections {
            out.append(s.title.uppercased())
            out += s.lines.map { $0.label.isEmpty ? $0.value : "\($0.label) : \($0.value)" }
            out.append("")
        }
        if !warnings.isEmpty { out.append("ALERTES"); out += warnings.map { "• \($0)" }; out.append("") }
        out.append(disclaimer)
        return out.joined(separator: "\n")
    }
}
