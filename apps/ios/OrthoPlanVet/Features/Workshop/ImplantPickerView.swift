import OrthoPlanCore
import SwiftUI

/// Choix d'un implant générique et de sa taille, avant de le poser sur la radiographie.
struct ImplantPickerView: View {
    let catalog: ImplantCatalog
    var onPick: (Implant, ImplantSize) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    @State private var type: ImplantType?

    init(catalog: ImplantCatalog, onPick: @escaping (Implant, ImplantSize) -> Void) {
        self.catalog = catalog
        self.onPick = onPick
    }

    var body: some View {
        List {
            Picker("Type", selection: $type) {
                Text("Tous les types").tag(ImplantType?.none)
                ForEach(ImplantType.allCases, id: \.self) { Text($0.label).tag(ImplantType?.some($0)) }
            }
            ForEach(catalog.filtered(text: search, type: type)) { implant in
                Section(implant.name) {
                    ForEach(implant.sizes) { size in
                        Button {
                            onPick(implant, size)
                            dismiss()
                        } label: {
                            HStack {
                                Text(size.label)
                                Spacer()
                                Image(systemName: "plus.circle")
                            }
                        }
                    }
                }
            }
        }
        .searchable(text: $search, prompt: "Rechercher un implant")
        .navigationTitle("Ajouter un implant")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Annuler") { dismiss() } }
        }
    }
}
