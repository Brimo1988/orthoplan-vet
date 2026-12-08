# OrthoPlan Vet — Rapport de session (8 décembre 2026)

> Outil d'aide à la planification : les mesures et recommandations doivent être vérifiées par le chirurgien responsable.

## 1. Résumé en trois lignes

- Le dépôt `Brimo1988/orthoplan-vet` est **sain jusqu'à la Phase 5** (lint, typecheck, 8 tâches Turbo, 136 + 95 + 29 + 22 + 16 tests au vert). Les chiffres de vos récapitulatifs sont exacts.
- **Les phases 6 à 9 décrites comme « livrées » n'existent pas dans le dépôt** : `main` s'arrête à la Phase 4 et la PR #6 (Phase 5) est encore ouverte.
- J'ai commencé la **Phase 6 (partielle)** sur la branche locale `feat/phase-6-results` (empilée sur la Phase 5). Je m'arrête ici comme demandé ; la Phase 7 n'a pas été commencée.

## 2. Ce qui a été fait (vérifié)

Branche `feat/phase-6-results`, commit `cae7dfe` — **local, non poussé, aucune PR**.

| Élément | Fichier | État |
| --- | --- | --- |
| Jeton de partage : 256 bits, seul le SHA-256 est conservé, calcul identique à la base (`sha256(utf8(jeton))`), statut actif/expiré/révoqué | `apps/web/lib/results/share-token.ts` + tests | OK, 8 tests |
| Synthèse d'un plan (mesures en mm, assistants, ostéotomies, implants, collisions) qui **réutilise** les calculs de l'atelier, donc mêmes valeurs qu'à l'écran | `apps/web/lib/results/summary.ts` + tests + `fixtures.ts` | OK, 8 tests |
| Migration : la RPC publique `get_shared_case` renvoie le rendu affichable (`display_path`, dimensions) et n'expose plus le chemin de l'original | `backend/supabase/migrations/20261208000000_shared_case_display.sql` + test RLS étendu | OK, 22 tests RLS |
| Dépendances ajoutées | `jspdf`, `jspdf-autotable` (apps/web) | installées, pas encore utilisées |

Après ces ajouts : `pnpm lint`, `typecheck` et `test` passent. Le build Next n'a pas été relancé.

## 3. Ce qui reste pour terminer la Phase 6

1. Générateur PDF (A4, pagination, image sans déformation, avertissement clinique, implants génériques) et export PNG annoté.
2. Méthodes du dépôt de données (Supabase **et** démo) : liste et restauration des versions (`annotations`, ajout seul), création et révocation de liens, commentaires.
3. Écran « Résultats » (`/cases/[id]/results/[radioId]`) avec fiche, exports, partage, versions, commentaires.
4. Page publique `/s/[jeton]` en lecture seule + route serveur qui signe l'image (clé service, après validation du jeton).
5. Textes FR/EN (espace de noms `results`) et tests.

## 4. Erreurs relevées dans les documents Phase 6 à 9 (à ne pas appliquer tels quels)

**SQL et architecture**
- Le SQL de la Phase 6 recrée `plan_versions`, `plan_shares`, `plan_comments` : le schéma réel a déjà `annotations`, `shares`, `comments`. La migration échouerait ou créerait des doublons.
- Le SQL de la Phase 8 suppose `subscriptions.clinic_id` et un statut `read_only` ; le schéma réel utilise `user_id` et le statut `expired`. Le mode lecture seule (avec 3 jours de grâce) existe déjà : `private.has_write_entitlement`.
- La politique « Strict Read-Only Enforcement » est une politique *permissive* : en PostgreSQL elle s'ajoute aux autres par OU et ne peut donc rien interdire. Il faudrait une politique `RESTRICTIVE`, ou mieux, la fonction existante.
- La politique de commentaires annonce « détenteurs de liens actifs » mais ne les gère pas.

**Code**
- `shareToken.ts` utilise `node:crypto` dans `packages/core`, censé être sans dépendance et utilisable dans le navigateur. J'ai utilisé Web Crypto.
- `generatePlanPDF` : image étirée à 182×100 mm (déformation), aucune pagination (les tableaux et avertissements débordent), option `fillStyle` inexistante, 4 mm par ligne d'avertissement sans retour à la ligne.
- `law25.ts` : `auditLogsCount: rawCases.length` compte des cas et non des journaux ; l'export annonce des données propriétaire « retirées » sans le faire.
- `next.config.js` : le motif `'/:(.*)'` est invalide (le dépôt a déjà `/:path*`) ; `'unsafe-eval'` est ajouté sans nécessité.
- Test E2E Playwright : `waitForEvent('download')` est appelé *après* le clic, ce qui crée une condition de course.
- `OfflineSyncManager.swift` : `uploadToSupabase` renvoie toujours `true`, donc les plans en attente sont **supprimés de la file sans avoir été envoyés** (perte de données) ; `isOnline` n'est jamais mis à jour.
- `calculateTPLO` Swift ne reproduit pas les erreurs typées ni les cas de référence partagés TS ↔ Swift de la Phase 1.

## 5. Phases 7 à 9 : pourquoi rien n'a été codé

- **Phase 7 (iOS)** : exige un Mac avec Xcode ; Swift n'est pas disponible dans cet environnement cloud. Vérification possible seulement via la CI macOS.
- **Phase 8 (abonnements)** : exige des comptes Stripe et Apple et la création des produits.
- **Phase 9 (déploiement)** : exige un projet Supabase ca-central-1, Vercel et un compte développeur Apple (TestFlight).
- Le format de plan reste en 1.0.0 jusqu'au gel de la Phase 9 ; l'app iOS n'exige aujourd'hui que cette version et ne lit pas encore les implants.

## 6. Prochaines actions recommandées

1. Relire et fusionner la PR #6 (Phase 5, CI verte).
2. Me dire si je dois pousser `feat/phase-6-results` (rien n'est poussé pour l'instant : le conteneur est éphémère, le commit sera perdu s'il n'est pas poussé).
3. Reprendre la Phase 6 aux points du §3, puis la Phase 7 sur un Mac.
