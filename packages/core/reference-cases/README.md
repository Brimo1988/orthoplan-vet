# Cas de référence partagés TS ↔ Swift

Chaque fichier `*.json` décrit une entrée et la sortie attendue d'une fonction de `@orthoplan/core`
(ex. `distance`, `angle3`, `tpa`, `rotateFragment`). Les mêmes fichiers sont lus par les tests
Vitest (`packages/core`) et XCTest (`apps/ios/Packages/OrthoPlanCore`) : un algorithme n'est
considéré porté en Swift que s'il passe exactement les mêmes cas, aux tolérances de
`src/tolerance.ts` (±0,1° / ±0,1 mm).

Format :

```json
{ "fn": "distanceMm", "input": { ... }, "expected": 12.3, "tolerance": 0.1, "source": "calcul manuel" }
```

Les cas sont ajoutés en Phase 1.
