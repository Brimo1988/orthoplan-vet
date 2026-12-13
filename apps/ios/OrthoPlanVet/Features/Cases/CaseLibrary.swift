import Observation
import OrthoPlanCore
import SwiftUI
import UIKit

/// Cas enregistrés sur l'appareil (hors ligne) et catalogue d'implants génériques.
@MainActor
@Observable
final class CaseLibrary {
    private(set) var cases: [LocalCase] = []
    var errorMessage: String?
    /// Faux en lecture seule (abonnement échu) : consultation, export et suppression restent permis.
    var canWrite = true
    static let readOnlyMessage = "Lecture seule : abonnez-vous pour créer ou modifier des cas. Vos cas restent consultables et exportables."
    let store: CaseStore?
    let catalog: ImplantCatalog?

    init() {
        // Tests d'interface : dossier temporaire vide à chaque lancement.
        if ProcessInfo.processInfo.arguments.contains("-uitest") {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("uitest-\(UUID().uuidString)")
            store = try? CaseStore(root: dir)
        } else {
            store = try? CaseStore.appDefault()
        }
        catalog = Bundle.main.url(forResource: "demo-catalog", withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }
            .flatMap { try? ImplantCatalog.decode($0) }
        reload()
    }

    func reload() { cases = store?.list() ?? [] }

    @discardableResult
    func save(_ c: LocalCase) -> LocalCase {
        guard canWrite else { errorMessage = Self.readOnlyMessage; return c }
        guard let store else { errorMessage = "Stockage local indisponible."; return c }
        do {
            let saved = try store.save(c)
            reload()
            return saved
        } catch {
            errorMessage = "Enregistrement impossible."
            return c
        }
    }

    func delete(_ id: UUID) {
        try? store?.delete(id)
        reload()
    }

    /// Loi 25 : efface tous les cas et leurs images de l'appareil. Renvoie le nombre de cas effacés.
    func eraseAll() -> Int {
        let n = (try? store?.eraseAll()) ?? nil
        reload()
        if n == nil { errorMessage = "Effacement incomplet. Réessayez." }
        return n ?? 0
    }

    func image(for c: LocalCase) -> UIImage? {
        guard let url = store?.imageURL(for: c), let data = try? Data(contentsOf: url) else { return nil }
        return UIImage(data: data)
    }

    /// Normalise l'image (orientation, taille max), l'enregistre et renvoie le cas mis à jour.
    func attach(_ image: UIImage, to c: LocalCase, credit: String? = nil) -> LocalCase {
        guard canWrite else { errorMessage = Self.readOnlyMessage; return c }
        let normalized = ImageNormalizer.normalized(image)
        guard let store, let data = normalized.jpegData(compressionQuality: 0.92) else {
            errorMessage = "Image illisible."
            return c
        }
        do {
            var updated = c
            updated.imageFile = try store.storeImage(data, for: c.id, fileExtension: "jpg")
            updated.imageWidthPx = normalized.size.width
            updated.imageHeightPx = normalized.size.height
            updated.imageCredit = credit
            // Une nouvelle radio invalide les points posés sur l'ancienne.
            updated.calibration = nil
            updated.tplo = TploWizardInput(targetTpaDeg: c.tplo.targetTpaDeg, bladeRadiusMm: c.tplo.bladeRadiusMm)
            updated.implants = []
            return save(updated)
        } catch {
            errorMessage = "Enregistrement de l'image impossible."
            return c
        }
    }

    /// Cas d'exemple avec une vraie radiographie sous licence libre (CC BY-SA 4.0).
    func createSample() -> LocalCase? {
        guard canWrite else { errorMessage = Self.readOnlyMessage; return nil }
        guard let url = Bundle.main.url(forResource: "grasset-lccr-suture-ml", withExtension: "png"),
              let image = UIImage(contentsOfFile: url.path) else { return nil }
        var c = LocalCase(title: "Exemple — grasset gauche (LCCr)", species: .dog, laterality: .left)
        c.notes = "Radiographie d'exemple : Bichon frisé, vue médiolatérale, après suture fabello-tibiale latérale."
        c = save(c)
        return attach(image, to: c, credit: "Corak80, CC BY-SA 4.0, Wikimedia Commons")
    }
}

enum ImageNormalizer {
    /// Redessine l'image orientée « haut », à l'échelle 1 (1 point = 1 pixel), côté max 4096 px.
    static func normalized(_ image: UIImage, maxSide: CGFloat = 4096) -> UIImage {
        let px = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
        let k = min(1, maxSide / max(px.width, px.height, 1))
        let target = CGSize(width: max(1, (px.width * k).rounded()), height: max(1, (px.height * k).rounded()))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: target, format: format).image { ctx in
            UIColor.black.setFill()
            ctx.fill(CGRect(origin: .zero, size: target))
            image.draw(in: CGRect(origin: .zero, size: target))
        }
    }
}
