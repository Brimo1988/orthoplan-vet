import OrthoPlanCore
import SwiftUI

/// Confidentialité (Loi 25) : ce qui est conservé, export portable, effacement complet.
struct PrivacyView: View {
    @Environment(CaseLibrary.self) private var library
    @Environment(SubscriptionModel.self) private var subscription
    @State private var exportURL: URL?
    @State private var confirmText = ""
    @State private var showConfirm = false
    @State private var erasedCount: Int?

    var body: some View {
        Form {
            Section("Vos données") {
                Text("Les cas, radiographies et plans sont enregistrés sur cet appareil. Aucune donnée de santé ni coordonnée n'est envoyée dans les journaux ou à des services d'analyse.")
                Text("Vous pouvez à tout moment obtenir une copie de vos données ou les effacer, même en lecture seule.")
                    .foregroundStyle(OPColor.textMuted)
            }
            .font(.subheadline)

            Section("Exporter") {
                Button {
                    exportURL = makeExport()
                } label: {
                    Label("Préparer l'export (JSON)", systemImage: "square.and.arrow.down")
                }
                .accessibilityIdentifier("prepare-export")
                if let exportURL {
                    ShareLink(item: exportURL) {
                        Label("Partager le fichier d'export", systemImage: "square.and.arrow.up")
                    }
                    .accessibilityIdentifier("share-export")
                }
            }

            Section {
                Text("Pour confirmer, tapez SUPPRIMER. Tous les cas et leurs radiographies seront effacés de l'appareil.")
                    .font(.footnote)
                TextField("SUPPRIMER", text: $confirmText)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("erase-confirm")
                Button("Tout effacer", role: .destructive) { showConfirm = true }
                    .disabled(confirmText != "SUPPRIMER")
                    .accessibilityIdentifier("erase-all")
                if let erasedCount {
                    Text("\(erasedCount) cas effacé(s).")
                        .font(.footnote)
                        .accessibilityIdentifier("erase-done")
                }
            } header: {
                Text("Effacer toutes mes données")
            }

            Section("Responsable de la protection des renseignements personnels") {
                Text("À compléter par la clinique avant la mise en service (nom et moyen de contact).")
                    .font(.footnote)
                    .foregroundStyle(OPColor.textMuted)
            }
        }
        .navigationTitle("Confidentialité")
        .confirmationDialog("Effacer définitivement toutes les données ?", isPresented: $showConfirm, titleVisibility: .visible) {
            Button("Tout effacer", role: .destructive) {
                erasedCount = library.eraseAll()
                confirmText = ""
                exportURL = nil
            }
        }
        .accessibilityIdentifier("privacy")
    }

    private func makeExport() -> URL? {
        guard let store = library.store,
              let data = try? store.export(subscription: subscription.snapshot).encoded() else {
            library.errorMessage = "Export impossible."
            return nil
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("orthoplan-vet-export.json")
        do {
            try data.write(to: url, options: [.atomic, .completeFileProtection])
            return url
        } catch {
            library.errorMessage = "Export impossible."
            return nil
        }
    }
}
