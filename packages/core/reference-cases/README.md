# Cas de référence partagés TS ↔ Swift

Chaque fichier `*.json` regroupe des cas pour un thème. Les **mêmes fichiers** sont rejoués par :

| Lecteur                                                             | Rôle                                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `packages/core/src/reference-cases.test.ts` (Vitest)                | moteur TypeScript, source de vérité                                |
| `apps/ios/Packages/OrthoPlanCore/Tests/…/ReferenceCasesTests.swift` | port Swift : un algorithme n'est porté que s'il passe tous les cas |
| `verify_independent.py` (Python, bibliothèque standard)             | recalcule chaque valeur attendue avec des formules **différentes** |

Les trois tournent en CI. Une valeur attendue est donc confirmée par deux implémentations
indépendantes (TS et Python), puis exigée du port Swift.

## Format

```json
{
  "description": "Thème du fichier",
  "cases": [
    {
      "name": "segment horizontal de 250 px pour 25 mm",
      "fn": "calibrateLine",
      "input": { "a": { "x": 10, "y": 10 }, "b": { "x": 260, "y": 10 }, "knownLengthMm": 25 },
      "expected": { "mmPerPx": 0.1 },
      "tolerance": 1e-12,
      "source": "calcul manuel"
    }
  ]
}
```

- `expected` est un objet de valeurs numériques (éventuellement imbriquées : `{"center": {"x": …}}`
  est comparé comme `center.x`). Seules les clés présentes sont vérifiées.
- `"expected": null` : la fonction doit renvoyer « aucun résultat » (droites parallèles, par exemple).
- `"expected": { "error": "DEGENERATE" | "INVALID_INPUT" }` : la fonction doit lever cette erreur.
- `tolerance` est absolue, dans l'unité de la valeur (px, mm, mm², degrés). Les cas sont bien plus
  stricts que la tolérance contractuelle (±0,1° / ±0,1 mm) : on vérifie l'algorithme, pas l'affichage.
- `source` : « calcul manuel » (valeur exacte connue : triangle 3-4-5, 90°, carré…) ou
  « calcul indépendant » (valeur produite par `verify_independent.py`).

## Fonctions couvertes

| `fn`                                                      | Sortie comparée                                                                   |
| --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `distancePx`, `distanceMm`                                | `px`, `mm`                                                                        |
| `calibrateLine`, `calibrateSphere`                        | `mmPerPx` (+ `center`, `radiusPx` pour la bille)                                  |
| `angle3Deg`, `signedAngleDeg`                             | `deg`                                                                             |
| `angleBetweenLinesDeg`, `angleBetweenSegmentsDeg`         | `deg` (aigu pour les droites, orienté pour les segments)                          |
| `polygonAreaPx2`, `polygonAreaMm2`                        | `px2`, `mm2`                                                                      |
| `circleFrom3Points`, `fitCircle`                          | `center`, `radiusPx`                                                              |
| `lineIntersection`                                        | `point` ou `null`                                                                 |
| `applyFragmentTransform`, `applyInverseFragmentTransform` | `point`                                                                           |
| `cora`                                                    | `point`, `angulationDeg`, `signedAngulationDeg` ou `null`                         |
| `tibialPlateauAngleDeg`                                   | `deg`                                                                             |
| `planTploRotation`                                        | `tpaDeg`, `rotationDeg`, `resultingTpaDeg`, `predictedTpaDeg`, `chordMm`, `arcMm` |
| `rotationChordMm`                                         | `mm`                                                                              |

## Ajouter un cas

1. Ajouter l'entrée dans le fichier JSON du thème (valeur exacte si elle est connue à la main).
2. `python3 packages/core/reference-cases/verify_independent.py` doit afficher « N/N cas confirmés ».
3. `pnpm --filter @orthoplan/core test` (et `swift test` sur Mac) doivent passer.
