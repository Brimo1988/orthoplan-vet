/**
 * Accès aux données de l'app web. Deux implémentations :
 *  - SupabaseRepository : production, RLS appliquée par la base, contacts chiffrés côté serveur ;
 *  - DemoRepository : sans compte ni serveur, tout reste dans le navigateur (IndexedDB).
 * Les écrans ne connaissent que cette interface.
 */
import type {
  AttachmentRecord,
  CaseFields,
  CaseQuery,
  CaseRecord,
  ContactFields,
  ContactKind,
  RadiographRecord,
  RadiographView,
  Side,
} from "@/lib/domain/case";
import type { Plan } from "@orthoplan/plan-schema";
import type { Implant } from "@orthoplan/implants";
import type { ShareDuration, ShareRecord, SharedCase } from "@/lib/domain/share";
import type { SubscriptionSnapshot } from "@orthoplan/core";

export interface NewRadiograph {
  fileName: string;
  mimeType: RadiographRecord["mimeType"];
  widthPx: number;
  heightPx: number;
  /** Fichier d'origine, conservé tel quel (y compris DICOM). */
  original: Blob;
  /** Rendu affichable (PNG) : identique à l'original pour JPG/PNG, converti pour DICOM. */
  display: Blob;
  /** Miniature JPEG (≤ 320 px). */
  thumbnail: Blob;
  view?: RadiographView;
  laterality?: Side;
  takenOn?: string | null;
}

export interface RadiographPatch {
  view?: RadiographView;
  laterality?: Side;
  takenOn?: string | null;
  sortOrder?: number;
}

export interface CaseRepository {
  readonly mode: "supabase" | "demo";

  listCases(query: CaseQuery): Promise<CaseRecord[]>;
  getCase(id: string): Promise<CaseRecord | null>;
  createCase(fields: CaseFields): Promise<CaseRecord>;
  updateCase(id: string, fields: CaseFields): Promise<CaseRecord>;
  deleteCase(id: string): Promise<void>;

  getContacts(caseId: string): Promise<Partial<Record<ContactKind, ContactFields>>>;
  saveContact(caseId: string, contact: ContactFields): Promise<void>;

  listRadiographs(caseId: string): Promise<RadiographRecord[]>;
  addRadiograph(caseId: string, r: NewRadiograph): Promise<RadiographRecord>;
  updateRadiograph(id: string, patch: RadiographPatch): Promise<void>;
  deleteRadiograph(id: string): Promise<void>;
  /** URL temporaire (signée ou blob:) de l'image affichable. */
  radiographUrl(r: RadiographRecord, variant: "display" | "thumbnail"): Promise<string>;

  listAttachments(caseId: string): Promise<AttachmentRecord[]>;
  addAttachment(caseId: string, file: File): Promise<AttachmentRecord>;
  deleteAttachment(id: string): Promise<void>;
  attachmentUrl(a: AttachmentRecord): Promise<string>;

  /** Dernière version enregistrée du plan d'une radiographie (validée), ou null. */
  getLatestPlan(radiographId: string): Promise<Plan | null>;
  /**
   * Enregistre une NOUVELLE version (historique en ajout seul) ; `plan.revision` est le numéro de
   * version. Lève `PlanConflictError` si cette version existe déjà (autre appareil plus rapide).
   */
  savePlan(plan: Plan): Promise<void>;

  /**
   * Catalogue PERSONNEL d'implants (importé en CSV/JSON). Le catalogue de démonstration est livré
   * avec l'app et n'est pas stocké ici.
   */
  listCustomImplants(): Promise<Implant[]>;
  /** Ajoute ou remplace (même identifiant) les implants donnés. */
  saveCustomImplants(implants: Implant[]): Promise<void>;
  deleteCustomImplant(id: string): Promise<void>;
  /** Identifiants des implants favoris (démonstration ou personnels). */
  listImplantFavorites(): Promise<string[]>;
  setImplantFavorite(implantId: string, favorite: boolean): Promise<void>;

  /** Liens de partage d'un cas (actifs, expirés et révoqués), du plus récent au plus ancien. */
  listShares(caseId: string): Promise<ShareRecord[]>;
  /** Crée un lien ; le jeton n'est renvoyé qu'ici (seul son hachage est conservé). */
  createShare(caseId: string, days: ShareDuration): Promise<{ share: ShareRecord; token: string }>;
  revokeShare(id: string): Promise<void>;
  /** Lecture publique par jeton : null si le lien est inconnu, révoqué ou expiré. */
  getSharedCase(token: string): Promise<SharedCase | null>;

  /**
   * Abonnement de l'utilisateur (essai, mensuel, annuel). En production, il est écrit uniquement par
   * le serveur (webhooks Stripe / App Store) ; en démonstration, un essai local de 30 jours.
   */
  getSubscription(): Promise<SubscriptionSnapshot | null>;
}

export class PlanConflictError extends Error {
  constructor() {
    super("plan_conflict");
    this.name = "PlanConflictError";
  }
}

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_RADIOGRAPH_BYTES = 80 * 1024 * 1024;
