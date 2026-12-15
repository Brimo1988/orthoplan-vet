import OrthoPlanCore
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

enum WorkshopMode: String, CaseIterable, Identifiable {
    case calibration = "Calibration"
    case tplo = "TPLO"
    case implants = "Implants"
    var id: String { rawValue }
}

/// Atelier iOS : import de la radiographie, calibration, assistant TPLO, implants génériques.
struct WorkshopView: View {
    @Environment(CaseLibrary.self) private var library
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State var item: LocalCase
    @State private var image: UIImage?
    @State private var mode: WorkshopMode = .calibration
    @State private var calPoints: [Point2D] = []
    @State private var calLength: Double = 25
    @State private var showMoved = true
    @State private var selectedImplant: UUID?
    @State private var showImplantPicker = false
    @State private var photoItem: PhotosPickerItem?
    @State private var showCamera = false

    init(item: LocalCase) {
        _item = State(initialValue: item)
    }

    private var options: PlanDrawingOptions {
        var o = PlanDrawingOptions()
        o.showMovedFragment = showMoved
        o.pendingPoints = mode == .calibration ? calPoints : []
        o.selectedImplant = mode == .implants ? selectedImplant : nil
        return o
    }

    var body: some View {
        Group {
            if let image {
                if sizeClass == .regular {
                    HStack(spacing: 0) {
                        canvas(image).allowsHitTesting(library.canWrite)
                        Divider()
                        ScrollView { editablePanel.padding(OPSpace.s4) }.frame(width: 360)
                    }
                } else {
                    VStack(spacing: 0) {
                        canvas(image).allowsHitTesting(library.canWrite).frame(minHeight: 320)
                        Divider()
                        ScrollView { editablePanel.padding(OPSpace.s4) }.frame(maxHeight: 340)
                    }
                }
            } else {
                importView
            }
        }
        .background(OPColor.bg)
        .navigationTitle(item.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink {
                    ResultsView(item: item)
                } label: {
                    Label("Résultats", systemImage: "doc.richtext")
                }
                .disabled(image == nil)
                .accessibilityIdentifier("open-results")
            }
            ToolbarItem(placement: .secondaryAction) { importMenu.disabled(!library.canWrite) }
        }
        .onAppear {
            image = library.image(for: item)
            if item.calibration != nil { mode = item.tplo.isComplete ? .implants : .tplo }
        }
        .onChange(of: photoItem) { _, newItem in
            guard let newItem else { return }
            Task {
                if let data = try? await newItem.loadTransferable(type: Data.self), let ui = UIImage(data: data) {
                    attach(ui)
                }
                photoItem = nil
            }
        }
        .onDrop(of: [.image], isTargeted: nil) { providers in
            guard let provider = providers.first else { return false }
            _ = provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                guard let data, let ui = UIImage(data: data) else { return }
                Task { @MainActor in attach(ui) }
            }
            return true
        }
        .sheet(isPresented: $showCamera) {
            CameraPicker { ui in attach(ui) }.ignoresSafeArea()
        }
        .sheet(isPresented: $showImplantPicker) {
            if let catalog = library.catalog {
                NavigationStack {
                    ImplantPickerView(catalog: catalog) { implant, size in addImplant(implant, size) }
                }
            }
        }
    }

    // MARK: - Import

    private var importMenu: some View {
        Menu {
            PhotosPicker(selection: $photoItem, matching: .images) {
                Label("Photothèque", systemImage: "photo.on.rectangle")
            }
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button { showCamera = true } label: { Label("Appareil photo", systemImage: "camera") }
            }
        } label: {
            Label("Changer la radiographie", systemImage: "photo.badge.plus")
        }
    }

    private var importView: some View {
        VStack(spacing: OPSpace.s4) {
            ContentUnavailableView(
                "Importez une radiographie",
                systemImage: "photo.badge.plus",
                description: Text("Depuis la photothèque, l'appareil photo, ou en glissant une image ici (iPad).")
            )
            PhotosPicker(selection: $photoItem, matching: .images) {
                Label("Choisir dans la photothèque", systemImage: "photo.on.rectangle")
                    .frame(maxWidth: 320)
            }
            .buttonStyle(.borderedProminent)
            .accessibilityIdentifier("import-photos")
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button { showCamera = true } label: {
                    Label("Photographier la radiographie", systemImage: "camera").frame(maxWidth: 320)
                }
                .buttonStyle(.bordered)
            }
            DisclaimerView().frame(maxWidth: 480)
        }
        .padding(OPSpace.s6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// En lecture seule, le panneau reste lisible mais ses commandes sont désactivées.
    @ViewBuilder
    private var editablePanel: some View {
        VStack(alignment: .leading, spacing: OPSpace.s3) {
            if !library.canWrite {
                Label("Lecture seule : ce plan peut être consulté et exporté, pas modifié.", systemImage: "lock")
                    .font(.footnote)
                    .foregroundStyle(OPColor.warning)
                    .accessibilityIdentifier("workshop-readonly")
            }
            panel.disabled(!library.canWrite)
        }
    }

    private func attach(_ ui: UIImage) {
        item = library.attach(ui, to: item)
        image = library.image(for: item)
        calPoints = []
        selectedImplant = nil
        mode = .calibration
    }

    // MARK: - Canvas

    private func canvas(_ image: UIImage) -> some View {
        WorkshopCanvas(
            image: image,
            item: item,
            catalog: library.catalog,
            options: options,
            implantMode: mode == .implants,
            onTap: handleTap,
            onMoveImplant: { id, p in
                if let i = item.implants.firstIndex(where: { $0.id == id }) {
                    item.implants[i].pose.position = p
                    selectedImplant = id
                }
            },
            onMoveEnded: commit
        )
    }

    private func handleTap(_ p: Point2D) {
        guard p.x >= 0, p.y >= 0, p.x <= item.imageWidthPx, p.y <= item.imageHeightPx else { return }
        switch mode {
        case .calibration:
            if calPoints.count >= 2 { calPoints = [] }
            calPoints.append(p)
        case .tplo:
            guard !item.tplo.isComplete else { return }
            item.tplo.addPoint(p)
            commit()
        case .implants:
            selectedImplant = hitImplant(p)
        }
    }

    private func hitImplant(_ p: Point2D) -> UUID? {
        guard let catalog = library.catalog else { return nil }
        let shapes = item.placedImplants(catalog: catalog).shapes
        return item.implants.reversed().first { i in shapes[i.id].map { pointInPolygon(p, convexHull($0.outline)) } ?? false }?.id
    }

    private func commit() { item = library.save(item) }

    // MARK: - Panneau

    @ViewBuilder
    private var panel: some View {
        VStack(alignment: .leading, spacing: OPSpace.s4) {
            Picker("Étape", selection: $mode) {
                ForEach(WorkshopMode.allCases) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .accessibilityIdentifier("workshop-mode")

            switch mode {
            case .calibration: calibrationPanel
            case .tplo: tploPanel
            case .implants: implantsPanel
            }

            if let credit = item.imageCredit {
                Text("Image : \(credit)").font(.caption2).foregroundStyle(OPColor.textMuted)
            }
            DisclaimerView()
        }
    }

    private var calibrationPanel: some View {
        VStack(alignment: .leading, spacing: OPSpace.s3) {
            Text("Touchez les deux extrémités d'une longueur connue (règle, bille de calibration…).")
                .font(.callout)
            HStack {
                Text("Longueur connue")
                Spacer()
                TextField("mm", value: $calLength, format: .number.precision(.fractionLength(0...2)))
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 80)
                    .textFieldStyle(.roundedBorder)
                Text("mm")
            }
            HStack {
                Button("Recommencer") { calPoints = [] }.buttonStyle(.bordered)
                Button("Valider la calibration") {
                    item.calibration = LocalCalibration(a: calPoints[0], b: calPoints[1], knownLengthMm: calLength)
                    calPoints = []
                    commit()
                    mode = .tplo
                }
                .buttonStyle(.borderedProminent)
                .disabled(calPoints.count != 2 || !(calLength > 0))
                .accessibilityIdentifier("validate-calibration")
            }
            if let mmPerPx = item.mmPerPx {
                Label("Calibrée : \(mmPerPx.formatted(.number.precision(.fractionLength(4)))) mm/px", systemImage: "checkmark.seal")
                    .foregroundStyle(OPColor.success)
                    .font(.callout)
            } else {
                Label("Sans calibration, les longueurs ne sont pas en millimètres.", systemImage: "exclamationmark.triangle")
                    .foregroundStyle(OPColor.warning)
                    .font(.callout)
            }
        }
    }

    private var stepPrompt: String {
        switch item.tplo.nextStep {
        case .plateau:
            return item.tplo.plateau.isEmpty ? "Plateau tibial : touchez le bord crânial." : "Plateau tibial : touchez le bord caudal."
        case .axis:
            return item.tplo.axis.isEmpty ? "Axe fonctionnel : touchez l'éminence intercondylaire." : "Axe fonctionnel : touchez le centre du talus."
        case .center:
            return "Touchez le centre de l'ostéotomie (près de l'intersection plateau / axe)."
        case nil:
            return "Saisie terminée. Ajustez la cible ou la lame si besoin."
        }
    }

    private var tploPanel: some View {
        VStack(alignment: .leading, spacing: OPSpace.s3) {
            Text(stepPrompt).font(.callout.weight(.medium)).accessibilityIdentifier("tplo-prompt")
            HStack {
                Button { item.tplo.undo(); commit() } label: { Label("Annuler le point", systemImage: "arrow.uturn.backward") }
                    .disabled(item.tplo.plateau.isEmpty)
                Spacer()
                Button(role: .destructive) {
                    item.tplo = TploWizardInput(targetTpaDeg: item.tplo.targetTpaDeg, bladeRadiusMm: item.tplo.bladeRadiusMm)
                    commit()
                } label: { Text("Tout effacer") }
            }
            .buttonStyle(.bordered)
            Stepper(value: Binding(get: { item.tplo.targetTpaDeg }, set: { item.tplo.targetTpaDeg = $0; commit() }), in: 0...30, step: 0.5) {
                Text("TPA visé : \(formatMeasurement(item.tplo.targetTpaDeg, unit: .degree))")
            }
            Stepper(value: Binding(get: { item.tplo.bladeRadiusMm }, set: { item.tplo.bladeRadiusMm = $0; commit() }), in: 0...40, step: 0.5) {
                Text(item.tplo.bladeRadiusMm == 0 ? "Rayon de lame : auto" : "Rayon de lame : \(formatMeasurement(item.tplo.bladeRadiusMm, unit: .millimeter))")
            }
            Toggle("Montrer le fragment tourné", isOn: $showMoved)
            if let r = item.tploResult {
                VStack(alignment: .leading, spacing: OPSpace.s2) {
                    ForEach(r.rows, id: \.key) { row in
                        HStack {
                            Text(PlanReport.rowLabels[row.key] ?? row.key).foregroundStyle(OPColor.textMuted)
                            Spacer()
                            Text(row.value.map { formatMeasurement($0, unit: row.unit == .deg ? .degree : .millimeter) } ?? "—")
                                .font(.body.monospacedDigit().weight(.semibold))
                        }
                        .font(.callout)
                    }
                    ForEach(r.warnings, id: \.self) { w in
                        Label(PlanReport.warningLabels[w] ?? w, systemImage: "exclamationmark.triangle")
                            .font(.footnote)
                            .foregroundStyle(OPColor.warning)
                    }
                }
                .padding(OPSpace.s3)
                .background(OPColor.surface, in: RoundedRectangle(cornerRadius: OPRadius.md))
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("tplo-results")
            }
        }
    }

    private var implantsPanel: some View {
        VStack(alignment: .leading, spacing: OPSpace.s3) {
            if item.mmPerPx == nil {
                Label("Calibrez d'abord l'image : les implants sont dessinés à l'échelle.", systemImage: "ruler")
                    .foregroundStyle(OPColor.warning)
                    .font(.callout)
            }
            Button { showImplantPicker = true } label: { Label("Ajouter un implant", systemImage: "plus") }
                .buttonStyle(.borderedProminent)
                .disabled(item.mmPerPx == nil || library.catalog == nil)
            Text("Touchez un implant pour le sélectionner, glissez-le pour le déplacer.")
                .font(.footnote)
                .foregroundStyle(OPColor.textMuted)
            if let id = selectedImplant, let index = item.implants.firstIndex(where: { $0.id == id }) {
                selectedEditor(index)
            }
            let collisions = library.catalog.map { item.placedImplants(catalog: $0).collisions } ?? []
            ForEach(item.implants) { implant in
                Button { selectedImplant = implant.id } label: {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(implant.name).font(.callout)
                            Text(implant.sizeLabel).font(.caption).foregroundStyle(OPColor.textMuted)
                        }
                        Spacer()
                        if collisions.contains(implant.id) {
                            Label("Chevauchement", systemImage: "exclamationmark.triangle.fill")
                                .labelStyle(.iconOnly)
                                .foregroundStyle(OPColor.danger)
                        }
                    }
                }
                .buttonStyle(.plain)
            }
            if !item.implants.isEmpty {
                Text(PlanReport.implantDisclaimer).font(.caption2).foregroundStyle(OPColor.textMuted)
            }
        }
    }

    @ViewBuilder
    private func selectedEditor(_ index: Int) -> some View {
        let implant = item.implants[index]
        VStack(alignment: .leading, spacing: OPSpace.s2) {
            Text(implant.name).font(.headline)
            if let sizes = library.catalog?.implant(id: implant.implantId)?.sizes {
                Picker("Taille", selection: Binding(
                    get: { item.implants[index].sizeId },
                    set: { newId in
                        item.implants[index].sizeId = newId
                        item.implants[index].sizeLabel = sizes.first { $0.id == newId }?.label ?? ""
                        commit()
                    }
                )) {
                    ForEach(sizes) { Text($0.label).tag($0.id) }
                }
            }
            HStack {
                Text("Rotation")
                Slider(value: Binding(get: { item.implants[index].pose.rotationDeg }, set: { item.implants[index].pose.rotationDeg = $0 }),
                       in: -180...180, step: 1, onEditingChanged: { editing in if !editing { commit() } })
                Text(formatMeasurement(implant.pose.rotationDeg, unit: .degree)).font(.caption.monospacedDigit()).frame(width: 56)
            }
            HStack {
                Toggle("Retourner", isOn: Binding(get: { item.implants[index].pose.flipped }, set: { item.implants[index].pose.flipped = $0; commit() }))
                Button(role: .destructive) {
                    item.implants.remove(at: index)
                    selectedImplant = nil
                    commit()
                } label: { Label("Retirer", systemImage: "trash") }
            }
        }
        .padding(OPSpace.s3)
        .background(OPColor.surface, in: RoundedRectangle(cornerRadius: OPRadius.md))
    }

    private func addImplant(_ implant: Implant, _ size: ImplantSize) {
        // Posé au centre de l'ostéotomie s'il existe, sinon au centre de l'image.
        let at = item.tplo.center ?? Point2D(x: item.imageWidthPx / 2, y: item.imageHeightPx / 2)
        let new = LocalImplant(implantId: implant.id, sizeId: size.id, name: implant.name, sizeLabel: size.label,
                               pose: ImplantPose(position: at, rotationDeg: 90))
        item.implants.append(new)
        selectedImplant = new.id
        commit()
    }
}

/// Appareil photo (UIImagePickerController).
struct CameraPicker: UIViewControllerRepresentable {
    var onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    init(onImage: @escaping (UIImage) -> Void) {
        self.onImage = onImage
    }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.onImage(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}
