import OrthoPlanCore
import SwiftUI

/// Coquille de navigation (split view iPad, pile sur iPhone) avec le système de design.
/// Phase 7 : cas enregistrés sur l'appareil, atelier (calibration, TPLO, implants), résultats et PDF.
struct RootView: View {
    @State private var selection: String? = "cases"
    @State private var library = CaseLibrary()

    var body: some View {
        NavigationSplitView {
            List(selection: $selection) {
                Label("Cas", systemImage: "folder").tag("cases")
                    .accessibilityIdentifier("nav-cases")
                Label("Implants", systemImage: "square.stack.3d.up").tag("implants")
                Label("Réglages", systemImage: "gearshape").tag("settings")
            }
            .navigationTitle("OrthoPlan Vet")
        } detail: {
            switch selection {
            case "implants":
                NavigationStack { ImplantLibraryView() }
            case "settings":
                NavigationStack { SettingsView() }
            default:
                CasesListView()
            }
        }
        .environment(library)
        .tint(OPColor.primary)
    }
}

struct SettingsView: View {
    @Environment(CaseLibrary.self) private var library

    var body: some View {
        Form {
            Section("Données") {
                LabeledContent("Cas sur l'appareil", value: "\(library.cases.count)")
                LabeledContent("En attente de synchronisation", value: "\(library.cases.filter(\.pendingSync).count)")
                Text("Les cas sont enregistrés sur l'appareil et restent disponibles hors ligne. La synchronisation avec le compte arrivera avec la configuration du serveur.")
                    .font(.footnote)
                    .foregroundStyle(OPColor.textMuted)
            }
            Section {
                DisclaimerView()
            }
            Section("Version") {
                LabeledContent("Application", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—")
            }
        }
        .navigationTitle("Réglages")
        .accessibilityIdentifier("home")
    }
}

struct DisclaimerView: View {
    var body: some View {
        Label {
            Text(PlanReport.disclaimer)
                .font(.footnote)
        } icon: {
            Image(systemName: "exclamationmark.shield")
                .foregroundStyle(OPColor.warning)
        }
        .padding(OPSpace.s3)
        .background(OPColor.surface2, in: RoundedRectangle(cornerRadius: OPRadius.md))
        .foregroundStyle(OPColor.textMuted)
        .accessibilityElement(children: .combine)
    }
}

#Preview {
    RootView()
}
