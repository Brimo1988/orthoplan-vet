# Contribuer à OrthoPlan Vet

## Flux de travail

1. Une branche par sujet (`feat/…`, `fix/…`), une PR vers `main`.
2. Avant de pousser : `pnpm lint && pnpm typecheck && pnpm test && pnpm check:generated && pnpm build`.
3. La CI (GitHub Actions) rejoue tout, plus `swift test` et le build iOS sur macOS.

## Règles

- **Formules** : uniquement dans `packages/core`, avec tests au dixième de degré et de mm, et un
  cas de référence JSON dans `packages/core/reference-cases` repris par les tests Swift.
- **Format de plan** : modifier `packages/plan-schema/src/plan.ts`, régénérer le JSON Schema,
  mettre à jour `SCHEMA_PLAN.md` et ajouter une fixture.
- **Base de données** : une nouvelle migration par changement (`backend/supabase/migrations`),
  RLS obligatoire sur toute nouvelle table, test dans `backend/tests/rls.test.ts`.
- **Textes** : jamais en dur ; ajouter la clé dans `apps/web/messages/fr.json` **et** `en.json`
  (la parité est testée).
- **Couleurs** : uniquement via les jetons (`packages/design-tokens`), puis `pnpm build`.
- **Données sensibles** : aucun secret dans le dépôt (`.env.example` seulement) ; aucune donnée
  de santé ou de contact dans les journaux ; pas de données ni de dessins de fabricants protégés.
- **Décisions** : toute décision technique ambiguë est ajoutée au journal de `ARCHITECTURE.md`.

## Commits

Messages en français ou en anglais, à l'impératif (« Ajoute le calcul du TPA »).
