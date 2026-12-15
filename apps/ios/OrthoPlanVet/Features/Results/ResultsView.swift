import OrthoPlanCore
import SwiftUI
import UIKit

/// Fiche de planification : image annotée, résultats, alertes, avertissement ; export PDF.
struct ResultsView: View {
    @Environment(CaseLibrary.self) private var library
    let item: LocalCase
    @State private var annotated: UIImage?
    @State private var pdfURL: URL?

    init(item: LocalCase) {
        self.item = item
    }

    private var report: PlanReport { PlanReport(case: item, catalog: library.catalog) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: OPSpace.s4) {
                if let annotated {
                    Image(uiImage: annotated)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 420)
                        .frame(maxWidth: .infinity)
                        .background(OPColor.canvas, in: RoundedRectangle(cornerRadius: OPRadius.md))
                }
                ForEach(report.sections, id: \.title) { section in
                    VStack(alignment: .leading, spacing: OPSpace.s2) {
                        Text(section.title).font(.headline)
                        ForEach(Array(section.lines.enumerated()), id: \.offset) { _, line in
                            HStack(alignment: .firstTextBaseline) {
                                if !line.label.isEmpty { Text(line.label).foregroundStyle(OPColor.textMuted) }
                                Spacer()
                                Text(line.value).font(.body.monospacedDigit()).multilineTextAlignment(.trailing)
                            }
                            .font(.callout)
                        }
                    }
                    .padding(OPSpace.s3)
                    .background(OPColor.surface, in: RoundedRectangle(cornerRadius: OPRadius.md))
                }
                ForEach(report.warnings, id: \.self) { w in
                    Label(w, systemImage: "exclamationmark.triangle").font(.footnote).foregroundStyle(OPColor.warning)
                }
                DisclaimerView()
            }
            .padding(OPSpace.s4)
            .frame(maxWidth: 760)
            .frame(maxWidth: .infinity)
        }
        .background(OPColor.bg)
        .navigationTitle("Résultats")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if let pdfURL {
                    ShareLink(item: pdfURL) { Label("Exporter le PDF", systemImage: "square.and.arrow.up") }
                        .accessibilityIdentifier("share-pdf")
                } else {
                    ProgressView()
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("results")
        .task {
            let image = library.image(for: item)
            annotated = image.map { PlanDrawing.renderAnnotated(image: $0, item: item, catalog: library.catalog) }
            pdfURL = PlanPDF.write(report: report, image: annotated, title: item.title)
        }
    }
}
