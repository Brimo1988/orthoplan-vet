import OrthoPlanCore
import SwiftUI
import UIKit

/// Radiographie zoomable (pincer), déplaçable (glisser), avec saisie des points au toucher
/// (doigt ou Apple Pencil). En mode Implants, glisser l'implant sélectionné le déplace.
struct WorkshopCanvas: View {
    let image: UIImage
    let item: LocalCase
    let catalog: ImplantCatalog?
    let options: PlanDrawingOptions
    let implantMode: Bool
    var onTap: (Point2D) -> Void
    var onMoveImplant: (UUID, Point2D) -> Void
    var onMoveEnded: () -> Void

    @State private var zoom: CGFloat = 1
    @State private var baseZoom: CGFloat = 1
    @State private var pan: CGSize = .zero
    @State private var basePan: CGSize = .zero
    @State private var drag: DragKind = .none

    init(image: UIImage, item: LocalCase, catalog: ImplantCatalog?, options: PlanDrawingOptions, implantMode: Bool,
         onTap: @escaping (Point2D) -> Void, onMoveImplant: @escaping (UUID, Point2D) -> Void, onMoveEnded: @escaping () -> Void) {
        self.image = image
        self.item = item
        self.catalog = catalog
        self.options = options
        self.implantMode = implantMode
        self.onTap = onTap
        self.onMoveImplant = onMoveImplant
        self.onMoveEnded = onMoveEnded
    }

    private enum DragKind: Equatable { case none, pan, implant(UUID, Point2D) }

    private func layout(_ size: CGSize) -> (scale: CGFloat, origin: CGPoint) {
        let w = max(item.imageWidthPx, 1), h = max(item.imageHeightPx, 1)
        let s = min((size.width - 24) / w, (size.height - 24) / h) * zoom
        return (s, CGPoint(x: size.width / 2 - w * s / 2 + pan.width, y: size.height / 2 - h * s / 2 + pan.height))
    }

    private func toImage(_ p: CGPoint, _ size: CGSize) -> Point2D {
        let l = layout(size)
        return Point2D(x: (p.x - l.origin.x) / l.scale, y: (p.y - l.origin.y) / l.scale)
    }

    private func hitImplant(_ p: Point2D) -> UUID? {
        guard let catalog else { return nil }
        let shapes = item.placedImplants(catalog: catalog).shapes
        return item.implants.reversed().first { i in shapes[i.id].map { pointInPolygon(p, convexHull($0.outline)) } ?? false }?.id
    }

    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            Canvas { ctx, canvasSize in
                let l = layout(canvasSize)
                var opts = options
                opts.screenScale = l.scale
                ctx.withCGContext { cg in
                    cg.translateBy(x: l.origin.x, y: l.origin.y)
                    cg.scaleBy(x: l.scale, y: l.scale)
                    PlanDrawing.draw(in: cg, image: image, item: item, catalog: catalog, options: opts)
                }
            }
            .background(OPColor.canvas)
            .contentShape(Rectangle())
            .gesture(
                SpatialTapGesture().onEnded { v in onTap(toImage(v.location, size)) }
            )
            .simultaneousGesture(
                DragGesture(minimumDistance: 6)
                    .onChanged { v in
                        if drag == .none {
                            let start = toImage(v.startLocation, size)
                            if implantMode, let id = options.selectedImplant ?? hitImplant(start), hitImplant(start) == id,
                               let pose = item.implants.first(where: { $0.id == id })?.pose {
                                drag = .implant(id, pose.position)
                            } else {
                                drag = .pan
                                basePan = pan
                            }
                        }
                        switch drag {
                        case .pan:
                            pan = CGSize(width: basePan.width + v.translation.width, height: basePan.height + v.translation.height)
                        case let .implant(id, origin):
                            let s = layout(size).scale
                            onMoveImplant(id, Point2D(x: origin.x + v.translation.width / s, y: origin.y + v.translation.height / s))
                        case .none:
                            break
                        }
                    }
                    .onEnded { _ in
                        if case .implant = drag { onMoveEnded() }
                        drag = .none
                    }
            )
            .simultaneousGesture(
                MagnifyGesture()
                    .onChanged { v in zoom = min(12, max(0.5, baseZoom * v.magnification)) }
                    .onEnded { _ in baseZoom = zoom }
            )
            .overlay(alignment: .bottomTrailing) {
                Button {
                    withAnimation { zoom = 1; baseZoom = 1; pan = .zero; basePan = .zero }
                } label: {
                    Image(systemName: "arrow.up.left.and.down.right.magnifyingglass")
                        .padding(OPSpace.s2)
                        .background(.ultraThinMaterial, in: Circle())
                }
                .padding(OPSpace.s3)
                .accessibilityLabel("Recentrer l'image")
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("workshop-canvas")
        }
    }
}
