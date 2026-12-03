# OrthoPlan Vet

Plateforme de planification préopératoire orthopédique pour chiens et chats : site web et
app iOS (iPad en priorité) partageant le même backend Supabase.

> **Avertissement** — Outil d'aide à la planification. Les mesures et recommandations
> doivent être vérifiées par le chirurgien responsable, qui demeure seul responsable de la
> décision clinique.

**État : Phase 0 terminée** (fondations). Voir [docs/PLAN.md](docs/PLAN.md) pour les 10 phases.

## Structure

```
apps/web               Next.js 16 (App Router) + Tailwind 4 + composants façon shadcn/ui
apps/ios               SwiftUI iOS 17+ (XcodeGen) et Packages/OrthoPlanCore (port Swift du core)
packages/core          Géométrie vétérinaire pure, source de vérité des formules (Phase 1)
packages/plan-schema   Format de plan versionné : Zod → plan.schema.json + fixtures partagées TS/Swift
packages/design-tokens Jetons de design → CSS (web) et Swift (iOS), contraste AA testé
backend/supabase       Migrations Postgres, RLS, stockage ; tests RLS sur Postgres embarqué (PGlite)
brand                  Logo et icône d'application (identité originale)
docs                   Plan de réalisation, guide utilisateur
```

## Démarrage

Prérequis : Node 22+, pnpm 10 (`corepack enable`). Pour iOS : macOS, Xcode 16+, `brew install xcodegen`.

```bash
pnpm install
pnpm dev                 # web sur http://localhost:3000 (vitrine : /design)
pnpm test                # tous les tests (core, format de plan, jetons, RLS)
pnpm lint && pnpm typecheck && pnpm build
pnpm check:generated     # vérifie que JSON Schema, CSS et Swift générés sont à jour
```

Base de données locale (optionnel, nécessite Docker et la CLI Supabase) :

```bash
cd backend && supabase start && supabase db reset
cp ../.env.example ../apps/web/.env.local   # puis renseigner les clés affichées
```

iOS :

```bash
cd apps/ios && xcodegen generate && open OrthoPlanVet.xcodeproj
cd apps/ios/Packages/OrthoPlanCore && swift test
```

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — choix techniques et décisions
- [SCHEMA_PLAN.md](SCHEMA_PLAN.md) — format de plan partagé web/iOS
- [CONTRIBUTING.md](CONTRIBUTING.md) — conventions et flux de travail
- [docs/GUIDE_UTILISATEUR.md](docs/GUIDE_UTILISATEUR.md) — guide court
