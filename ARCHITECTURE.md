# Architecture — OrthoPlan Vet

## Vue d'ensemble

```
             ┌──────────────┐        ┌──────────────┐
             │  apps/web    │        │  apps/ios    │
             │  Next.js 16  │        │  SwiftUI 17+ │
             └──────┬───────┘        └──────┬───────┘
   @orthoplan/core  │  plan-schema          │  OrthoPlanCore (Swift)
   (TS, formules)   │  (Zod → JSON Schema)  │  mêmes cas de référence JSON
                    ▼                       ▼
             ┌──────────────────────────────────────┐
             │ Supabase (ca-central-1)              │
             │ Postgres + RLS · Auth · Storage ·    │
             │ Realtime · Edge Functions            │
             └──────────────────────────────────────┘
```

- **Une seule source de vérité par sujet** : formules dans `packages/core` (portées en Swift et
  validées par les mêmes fichiers JSON) ; format de plan dans `packages/plan-schema` (Zod, d'où
  sont générés le JSON Schema et les types) ; apparence dans `packages/design-tokens` (d'où sont
  générés le CSS et le Swift). La CI échoue si un fichier généré n'est pas à jour.
- **Sécurité dans la base** : toutes les tables ont la RLS ; les droits d'écriture et le mode
  lecture seule (abonnement expiré) sont appliqués par Postgres, pas seulement par l'interface.

## Modèle de données (backend/supabase/migrations)

| Table                                            | Rôle                                                                          | Accès (RLS)                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `users`                                          | Profil 1:1 avec `auth.users` (langue, clinique, consentements)                | soi-même ; nom visible des collaborateurs d'un cas                                     |
| `organizations`, `organization_members`          | Cliniques / groupes                                                           | membres                                                                                |
| `cases`                                          | Signalement, statut, notes, historique, bilans ; `search` tsvector (français) | lecture : membres du cas ; écriture : propriétaire/éditeur avec droit d'écriture actif |
| `case_members`                                   | Partage nominatif : `editor`, `mentor`, `student`, `viewer`                   | géré par le propriétaire                                                               |
| `case_contacts`                                  | Propriétaire/référant, **chiffré** (`*_enc`)                                  | propriétaire/éditeur seulement                                                         |
| `radiographs`                                    | Métadonnées d'image, chemin de stockage, orientation                          | membres du cas                                                                         |
| `annotations`                                    | Plans versionnés (JSONB), **ajout seul**                                      | lecture : membres ; ajout : propriétaire/éditeur                                       |
| `implants`, `implant_sizes`, `implant_favorites` | Catalogue générique + catalogues personnels                                   | global en lecture, personnel en écriture                                               |
| `shares`                                         | Liens en lecture seule (hachage SHA-256 du jeton, expiration, révocation)     | propriétaire ; lecture anonyme via `get_shared_case()`                                 |
| `comments`                                       | Commentaires ancrés (mentor/étudiant)                                         | membres ; modification de ses propres commentaires                                     |
| `subscriptions`                                  | Statut unifié Stripe / App Store                                              | lecture de soi ; écriture service seulement                                            |
| `audit_log`                                      | Qui, quoi, quel identifiant, quand — sans donnée de santé ni contact          | lecture de soi ; écriture via `log_event()`                                            |

Stockage : buckets privés `radiographs`, `thumbnails`, `clinic-logos` ; chemin
`{case_id}/{radiograph_id}/…` ; politiques fondées sur `can_read_case` / `can_write_case`.

## Décisions (journal)

| #   | Date       | Décision                                                                                                                                        | Raison                                                                                                                                                                                      |
| --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 2026-12-03 | **pnpm + Turborepo** pour le monorepo                                                                                                           | Standard, cache de tâches, workspaces stricts. L'app iOS reste hors du graphe pnpm (outillage Xcode).                                                                                       |
| D2  | 2026-12-03 | **TypeScript 6.0** (pas 7.0)                                                                                                                    | TS 7 (port natif) est trop récent pour Next.js et l'écosystème de lint ; 6.0 est stable.                                                                                                    |
| D3  | 2026-12-03 | **Zod 4 comme source du format de plan**, JSON Schema généré                                                                                    | Un seul endroit à modifier ; validation à l'exécution côté web/serveur ; JSON Schema publié pour iOS et partenaires.                                                                        |
| D4  | 2026-12-03 | **Coordonnées en pixels de l'image originale** dans le plan                                                                                     | Indépendantes du zoom, de la rotation d'affichage et de l'appareil ; mm obtenus par `mmPerPx`.                                                                                              |
| D5  | 2026-12-03 | **Plans en ajout seul** (`annotations`, une ligne par version)                                                                                  | Historique et restauration gratuits ; conflits résolus par « dernière écriture gagne » + versions conservées.                                                                               |
| D6  | 2026-12-03 | **Chiffrement applicatif AES-256-GCM** des contacts, clé hors base (`CONTACT_ENCRYPTION_KEY`)                                                   | pgsodium est déprécié chez Supabase ; une clé hors base protège aussi contre une fuite de sauvegarde. Format `v1:<iv>:<ciphertext>` pour la rotation.                                       |
| D7  | 2026-12-03 | **Lecture seule appliquée en base** (`has_write_entitlement`) avec 3 jours de grâce                                                             | Impossible à contourner depuis un client ; identique web/iOS.                                                                                                                               |
| D8  | 2026-12-03 | **Tests RLS sur PGlite** (Postgres embarqué, WASM) avec bouchons `auth`/`storage`                                                               | Rapides, sans Docker, exécutés en CI à chaque commit ; les migrations réelles sont appliquées telles quelles. Les tests d'intégration contre une vraie pile Supabase s'ajoutent en Phase 9. |
| D9  | 2026-12-03 | **Système de design par jetons** (pas de thème shadcn par défaut)                                                                               | Identité originale ; même palette web/iOS ; thème sombre neutre pour ne pas fausser la lecture des niveaux de gris. Contraste AA vérifié par les tests.                                     |
| D10 | 2026-12-03 | **Police système** (SF Pro / Segoe / Roboto)                                                                                                    | Aucun téléchargement de police au build, rendu natif sur iPad, chiffres tabulaires disponibles.                                                                                             |
| D11 | 2026-12-03 | **XcodeGen** (`project.yml`) au lieu d'un `.xcodeproj` versionné                                                                                | Évite les conflits de fusion ; projet reproductible en CI.                                                                                                                                  |
| D12 | 2026-12-03 | **i18n** : catalogues JSON par langue (`apps/web/messages`), branchés sur next-intl en Phase 2 ; String Catalogs côté iOS                       | Parité des clés FR/EN testée.                                                                                                                                                               |
| D13 | 2026-12-03 | **Hébergement des données au Canada** : projet Supabase en `ca-central-1`                                                                       | Loi 25 ; Vercel ne stocke pas de données de santé (fonctions sans état).                                                                                                                    |
| D14 | 2026-12-03 | **Identifiant iOS provisoire** `ca.orthoplanvet.app`                                                                                            | À confirmer avec le compte Apple Developer avant TestFlight (Phase 9).                                                                                                                      |
| D15 | 2026-12-03 | **Partage par lien** : jeton aléatoire ≥ 32 octets, seul son SHA-256 est stocké ; la fonction `get_shared_case` n'expose ni contacts ni notes   | Révocable, expirable, rien d'exploitable en cas de fuite de la table.                                                                                                                       |
| D16 | 2026-12-03 | **Ajustement de cercle géométrique** (Kåsa pour l'estimation initiale, puis Gauss-Newton sur la distance aux points)                            | Kåsa seul surestime le rayon sur un arc partiel ou des points bruités (tête fémorale, cotyle) ; le raffinement géométrique supprime ce biais pour un coût négligeable.                      |
| D17 | 2026-12-03 | **TPA signé, défini par l'ordre des points** : plateau `[crânial, caudal]`, axe `[éminence, talus]`                                             | Indépendant du côté (gauche/droit), du miroir et de la rotation de l'image ; un TPA négatif (sur-rotation) reste représentable. L'ordre est documenté dans le format de plan.               |
| D18 | 2026-12-03 | **Rotation TPLO = TPA − cible**, distance reportée = **corde** `2R·sin(Δ/2)` (arc aussi fourni) ; TPA **prédit** avec l'éminence déplacée       | Méthode classique ; le TPA prédit montre l'effet d'une ostéotomie décentrée. Les abaques des fabricants peuvent utiliser d'autres conventions : vérification par le chirurgien.             |
| D19 | 2026-12-03 | **Cas de référence vérifiés par un calcul Python indépendant** (`verify_independent.py`), en CI                                                 | Chaque valeur attendue est confirmée par deux implémentations aux formules différentes avant d'être exigée de TS et de Swift.                                                               |
| D20 | 2026-12-03 | **Erreurs géométriques typées** (`DEGENERATE`, `INVALID_INPUT`) ; « pas de solution » légitime renvoie `null` (droites parallèles, pas de CORA) | L'interface distingue une saisie à corriger d'une situation clinique normale (translation pure).                                                                                            |

## Conformité (résumé)

- Données personnelles du propriétaire optionnelles et chiffrées ; minimisation dans les liens partagés.
- Suppression de compte : cascade depuis `auth.users` (profil, cas, radiographies, plans, fichiers via tâche de purge du stockage en Phase 8).
- Journal d'audit sans contenu clinique ; journaux applicatifs sans données de santé ni de contact.
- En-têtes de sécurité (HSTS, CSP, X-Frame-Options, Permissions-Policy) dans `apps/web/next.config.ts`.
