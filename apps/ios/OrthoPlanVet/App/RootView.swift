import SwiftUI
import OrthoPlanCore

/// Coquille de navigation (split view iPad, pile sur iPhone) avec le système de design.
/// Phase 5 : la section « Implants » ouvre la bibliothèque générique.
/// La liste des cas, l'atelier et la synchronisation arrivent en Phase 7.
struct RootView: View {
    @State private var selection: String? = "cases"

    var body: some View {
        NavigationSplitView {
            List(selection: $selection) {
                Label("Cas", systemImage: "folder").tag("cases")
                Label("Implants", systemImage: "square.stack.3d.up").tag("implants")
                Label("Réglages", systemImage: "gearshape").tag("settings")
            }
            .navigationTitle("OrthoPlan Vet")
        } detail: {
            if selection == "implants" {
                NavigationStack { ImplantLibraryView() }
            } else {
                home
            }
        }
        .tint(OPColor.primary)
    }

    private var home: some View {
        VStack(alignment: .leading, spacing: OPSpace.s4) {
            Text("Planifiez vos chirurgies orthopédiques avec précision")
                .font(.largeTitle.weight(.semibold))
                .foregroundStyle(OPColor.text)
            Text("Mesure de démonstration : \(OrthoPlanCore.formatMeasurement(24.04, unit: .millimeter))")
                .font(.body.monospacedDigit())
                .foregroundStyle(OPColor.textMuted)
            DisclaimerView()
        }
        .padding(OPSpace.s6)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(OPColor.bg)
        .accessibilityIdentifier("home")
    }
}

struct DisclaimerView: View {
    var body: some View {
        Label {
            Text("Outil d'aide à la planification. Les mesures et recommandations doivent être vérifiées par le chirurgien responsable, qui demeure seul responsable de la décision clinique.")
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
