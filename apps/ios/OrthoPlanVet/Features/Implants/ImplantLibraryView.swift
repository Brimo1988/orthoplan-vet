import SwiftUI
import OrthoPlanCore

/// Phase 5 : bibliothèque d'implants génériques (lecture seule sur iPhone/iPad).
/// Le catalogue est le même fichier que celui du web (`packages/implants/catalog/demo-catalog.json`),
/// copié dans le bundle par XcodeGen. Le placement sur radiographie arrive avec l'atelier iOS (phase 7).
@MainActor
final class ImplantLibraryModel: ObservableObject {
    enum State {
        case loading
        case loaded(ImplantCatalog)
        case failed(String)
    }

    @Published private(set) var state: State = .loading

    func load() {
        guard case .loading = state else { return }
        guard let url = Bundle.main.url(forResource: "demo-catalog", withExtension: "json") else {
            state = .failed("Catalogue introuvable dans l'application.")
            return
        }
        do {
            state = .loaded(try ImplantCatalog.decode(Data(contentsOf: url)))
        } catch {
            state = .failed("Catalogue illisible.")
        }
    }
}

struct ImplantLibraryView: View {
    @StateObject private var model = ImplantLibraryModel()
    @State private var search = ""
    @State private var type: ImplantType?

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                ProgressView("Chargement du catalogue…")
            case .failed(let message):
                ContentUnavailableView(message, systemImage: "exclamationmark.triangle")
            case .loaded(let catalog):
                list(catalog)
            }
        }
        .navigationTitle("Implants")
        .navigationDestination(for: Implant.self) { ImplantDetailView(implant: $0) }
        .onAppear { model.load() }
    }

    @ViewBuilder
    private func list(_ catalog: ImplantCatalog) -> some View {
        let items = catalog.filtered(text: search, type: type)
        List {
            Section {
                Picker("Type", selection: $type) {
                    Text("Tous les types").tag(ImplantType?.none)
                    ForEach(ImplantType.allCases, id: \.self) { t in
                        Text(t.label).tag(ImplantType?.some(t))
                    }
                }
                .accessibilityIdentifier("implant-type")
            } footer: {
                Text("\(items.count) implant(s) générique(s) — tailles indicatives, à vérifier selon le fabricant.")
            }
            if items.isEmpty {
                ContentUnavailableView.search(text: search)
            }
            ForEach(items) { implant in
                NavigationLink(value: implant) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(implant.name).font(.body.weight(.medium))
                        Text("\(implant.type.label) · \(implant.sizes.count) taille(s)")
                            .font(.footnote)
                            .foregroundStyle(OPColor.textMuted)
                    }
                }
            }
        }
        .searchable(text: $search, prompt: "Nom, système, référence…")
        .accessibilityIdentifier("implant-list")
    }
}

struct ImplantDetailView: View {
    let implant: Implant
    @State private var sizeId: String

    init(implant: Implant) {
        self.implant = implant
        _sizeId = State(initialValue: implant.sizes.first?.id ?? "")
    }

    private var size: ImplantSize? {
        implant.sizes.first { $0.id == sizeId } ?? implant.sizes.first
    }

    var body: some View {
        Form {
            if let size {
                Section {
                    ImplantShapeView(shape: size.shape)
                        .frame(height: 180)
                        .accessibilityLabel("Aperçu à l'échelle de \(implant.name), \(size.label)")
                }
                Section("Taille") {
                    if implant.sizes.count > 1 {
                        Picker("Taille", selection: $sizeId) {
                            ForEach(implant.sizes) { Text($0.label).tag($0.id) }
                        }
                        .accessibilityIdentifier("implant-size")
                    } else {
                        Text(size.label)
                    }
                    if let reference = size.reference {
                        LabeledContent("Référence", value: reference)
                    }
                }
                Section("Dimensions") {
                    ForEach(size.dimensions.rows) { row in
                        LabeledContent(row.label, value: row.value)
                    }
                }
            }
            Section("Implant") {
                LabeledContent("Type", value: implant.type.label)
                LabeledContent("Fabricant", value: implant.manufacturer)
                if let system = implant.system { LabeledContent("Système", value: system) }
            }
            Section { DisclaimerView() }
        }
        .navigationTitle(implant.name)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Dessin à l'échelle d'une forme (contour, trous, détails), ajusté au cadre avec une barre de 10 mm.
struct ImplantShapeView: View {
    let shape: ImplantShape

    var body: some View {
        Canvas { context, canvasSize in
            let b = shape.bounds
            guard b.width > 0, b.height > 0 else { return }
            let margin: CGFloat = 16
            let barSpace: CGFloat = 24
            let availW = canvasSize.width - 2 * margin
            let availH = canvasSize.height - 2 * margin - barSpace
            let scale = min(availW / CGFloat(b.width), availH / CGFloat(b.height))
            let offsetX = margin + (availW - CGFloat(b.width) * scale) / 2
            let offsetY = margin + (availH - CGFloat(b.height) * scale) / 2
            func pt(_ x: Double, _ y: Double) -> CGPoint {
                CGPoint(x: offsetX + CGFloat(x - b.minX) * scale, y: offsetY + CGFloat(y - b.minY) * scale)
            }
            func path(_ points: [[Double]], closed: Bool) -> Path {
                var p = Path()
                for (i, q) in points.enumerated() where q.count >= 2 {
                    if i == 0 { p.move(to: pt(q[0], q[1])) } else { p.addLine(to: pt(q[0], q[1])) }
                }
                if closed { p.closeSubpath() }
                return p
            }

            let outline = path(shape.outline, closed: true)
            context.fill(outline, with: .color(OPColor.primary.opacity(0.18)))
            context.stroke(outline, with: .color(OPColor.primary), lineWidth: 1.5)
            for h in shape.holes where h.count >= 3 {
                let r = CGFloat(h[2]) * scale
                let c = pt(h[0], h[1])
                let hole = Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r))
                context.fill(hole, with: .color(OPColor.bg))
                context.stroke(hole, with: .color(OPColor.primary), lineWidth: 1)
            }
            for d in shape.details {
                context.stroke(path(d, closed: false), with: .color(OPColor.primary.opacity(0.7)), lineWidth: 1)
            }

            // Barre d'échelle 10 mm.
            let barLength = 10 * scale
            let y = canvasSize.height - margin
            var bar = Path()
            bar.move(to: CGPoint(x: margin, y: y))
            bar.addLine(to: CGPoint(x: margin + barLength, y: y))
            context.stroke(bar, with: .color(OPColor.textMuted), lineWidth: 2)
            context.draw(
                Text("10 mm").font(.caption2).foregroundStyle(OPColor.textMuted),
                at: CGPoint(x: margin + barLength + 6, y: y),
                anchor: .leading
            )
        }
    }
}

extension ImplantType {
    var label: String {
        switch self {
        case .plate: "Plaque"
        case .tploPlate: "Plaque TPLO"
        case .screw: "Vis"
        case .cage: "Cage / cale"
        case .pin: "Broche"
        case .wire: "Fil / cerclage"
        case .thrCup: "PTH – cupule"
        case .thrStem: "PTH – tige"
        case .thrHead: "PTH – tête"
        case .other: "Autre"
        }
    }
}

struct DimensionRow: Identifiable {
    let label: String
    let value: String
    var id: String { label }
}

extension ImplantDimensions {
    /// Lignes affichables (libellé, valeur formatée), dans l'ordre du web.
    var rows: [DimensionRow] {
        func mm(_ v: Double?) -> String? {
            v.map { OrthoPlanCore.formatMeasurement($0, unit: .millimeter) }
        }
        let candidates: [(String, String?)] = [
            ("Longueur", mm(lengthMm)),
            ("Largeur", mm(widthMm)),
            ("Diamètre", mm(diameterMm)),
            ("Épaisseur", mm(thicknessMm)),
            ("Trous", holes.map(String.init)),
            ("Ø trou", mm(holeDiameterMm)),
            ("Largeur de tête", mm(headWidthMm)),
            ("Longueur de tête", mm(headLengthMm)),
            ("Largeur distale", mm(distalWidthMm)),
            ("Longueur du col", mm(neckLengthMm)),
        ]
        return candidates.compactMap { label, value in value.map { DimensionRow(label: label, value: $0) } }
    }
}
