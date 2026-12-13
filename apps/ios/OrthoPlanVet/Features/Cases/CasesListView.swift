import OrthoPlanCore
import SwiftUI

/// Liste des cas enregistrés sur l'appareil (fonctionne hors ligne).
struct CasesListView: View {
    @Environment(CaseLibrary.self) private var library
    @State private var showNew = false
    @State private var path: [UUID] = []

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if library.cases.isEmpty {
                    ContentUnavailableView {
                        Label("Aucun cas", systemImage: "folder")
                    } description: {
                        Text("Créez un cas, importez une radiographie et planifiez. Tout reste sur l'appareil.")
                    } actions: {
                        Button("Nouveau cas") { showNew = true }
                            .buttonStyle(.borderedProminent)
                            .disabled(!library.canWrite)
                            .accessibilityIdentifier("new-case-empty")
                        Button("Ouvrir l'exemple (radiographie réelle)") {
                            if let c = library.createSample() { path.append(c.id) }
                        }
                        .accessibilityIdentifier("open-sample")
                    }
                } else {
                    List {
                        ForEach(library.cases) { c in
                            NavigationLink(value: c.id) { CaseRow(item: c) }
                        }
                        .onDelete { offsets in
                            for i in offsets { library.delete(library.cases[i].id) }
                        }
                        Section {
                            Button("Ouvrir l'exemple (radiographie réelle)") {
                                if let c = library.createSample() { path.append(c.id) }
                            }
                        }
                    }
                }
            }
            .navigationTitle("Cas")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { showNew = true } label: { Label("Nouveau cas", systemImage: "plus") }
                        .disabled(!library.canWrite)
                        .accessibilityHint(library.canWrite ? "" : "Indisponible en lecture seule")
                        .accessibilityIdentifier("new-case")
                }
            }
            .navigationDestination(for: UUID.self) { id in
                if let c = library.cases.first(where: { $0.id == id }) {
                    WorkshopView(item: c)
                } else {
                    ContentUnavailableView("Cas introuvable", systemImage: "questionmark.folder")
                }
            }
            .sheet(isPresented: $showNew) {
                NavigationStack {
                    NewCaseView { c in
                        let saved = library.save(c)
                        path.append(saved.id)
                    }
                }
            }
            .alert("Erreur", isPresented: Binding(get: { library.errorMessage != nil }, set: { if !$0 { library.errorMessage = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(library.errorMessage ?? "")
            }
        }
    }
}

struct CaseRow: View {
    let item: LocalCase

    var body: some View {
        VStack(alignment: .leading, spacing: OPSpace.s1) {
            Text(item.title).font(.headline)
            HStack(spacing: OPSpace.s2) {
                if !item.patientName.isEmpty { Text(item.patientName) }
                Text(item.species == .dog ? "Chien" : "Chat")
                if let tpa = item.tploResult?.plan.tpaDeg { Text("TPA \(formatMeasurement(tpa, unit: .degree))") }
                if item.imageFile == nil { Text("sans radio").italic() }
            }
            .font(.caption)
            .foregroundStyle(OPColor.textMuted)
            Text(item.updatedAt.formatted(date: .abbreviated, time: .shortened))
                .font(.caption2)
                .foregroundStyle(OPColor.textMuted)
        }
        .accessibilityElement(children: .combine)
    }
}

struct NewCaseView: View {
    var onCreate: (LocalCase) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var patient = ""
    @State private var species: Species = .dog
    @State private var laterality: Laterality = .left
    @State private var weight: Double?

    init(onCreate: @escaping (LocalCase) -> Void) {
        self.onCreate = onCreate
    }

    var body: some View {
        Form {
            Section("Cas") {
                TextField("Titre (ex. Rupture LCCr gauche)", text: $title)
                    .accessibilityIdentifier("case-title")
                TextField("Nom du patient (facultatif)", text: $patient)
            }
            Section("Patient") {
                Picker("Espèce", selection: $species) {
                    Text("Chien").tag(Species.dog)
                    Text("Chat").tag(Species.cat)
                }
                Picker("Côté", selection: $laterality) {
                    Text("Gauche").tag(Laterality.left)
                    Text("Droit").tag(Laterality.right)
                }
                TextField("Poids (kg)", value: $weight, format: .number.precision(.fractionLength(0...1)))
                    .keyboardType(.decimalPad)
            }
        }
        .navigationTitle("Nouveau cas")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Annuler") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button("Créer") {
                    onCreate(LocalCase(title: title.trimmingCharacters(in: .whitespaces), patientName: patient,
                                       species: species, weightKg: weight, laterality: laterality))
                    dismiss()
                }
                .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
                .accessibilityIdentifier("create-case")
            }
        }
    }
}
