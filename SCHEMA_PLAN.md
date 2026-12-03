# Format de plan OrthoPlan Vet — `schemaVersion` 1.0.0

Un **plan** décrit tout ce qui est dessiné sur **une** radiographie : réglages d'image,
orientation, calibration, calques, objets vectoriels et état des assistants. Le web et l'iOS
lisent et écrivent exactement ce format.

- Source de vérité : [`packages/plan-schema/src/plan.ts`](packages/plan-schema/src/plan.ts) (Zod).
- JSON Schema publié (draft 2020-12) : [`packages/plan-schema/plan.schema.json`](packages/plan-schema/plan.schema.json), généré par `pnpm --filter @orthoplan/plan-schema generate`.
- Exemples : [`packages/plan-schema/fixtures/valid`](packages/plan-schema/fixtures/valid) (lus par les tests TS **et** Swift).

## Conventions

| Sujet           | Règle                                                                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repère          | Pixels de l'image **originale** : origine en haut à gauche, x vers la droite, y vers le bas. Les réglages d'affichage (rotation, miroir, zoom) ne modifient jamais les coordonnées stockées. |
| Angles          | Degrés. Sens positif = horaire à l'écran (repère y vers le bas).                                                                                                                             |
| Longueurs       | Calculées : `longueur_mm = longueur_px × calibration.mmPerPx`. Aucune longueur en mm n'est stockée dans les objets : elles sont recalculées à partir de la calibration courante.             |
| Identifiants    | Chaînes stables (UUID v4 recommandé), uniques dans le plan.                                                                                                                                  |
| Dates           | ISO 8601 UTC (`2026-12-01T14:00:00.000Z`).                                                                                                                                                   |
| Couleurs        | `#RRGGBB`.                                                                                                                                                                                   |
| Champs inconnus | Refusés (`additionalProperties: false`) : toute extension passe par une nouvelle version.                                                                                                    |

## Structure

```jsonc
{
  "schemaVersion": "1.0.0",
  "id": "…", "caseId": "…", "radiographId": "…",
  "revision": 3,                      // = version enregistrée dans la table annotations
  "createdAt": "…", "updatedAt": "…",
  "image": { "widthPx": 2048, "heightPx": 2560, "brightness": 0, "contrast": 0,
             "invert": false, "rotationDeg": 0, "flipHorizontal": false, "flipVertical": false },
  "orientation": { "laterality": "left|right|bilateral|unknown", "view": "ML|LM|CrCd|CdCr|VD|DV|other" },
  "calibration": null | { "a": {x,y}, "b": {x,y}, "knownLengthMm": 25, "mmPerPx": 0.1, "method": "line|sphere" },
  "layers": [ { "id", "name", "visible", "locked", "order" } ],
  "objects": [ /* voir ci-dessous */ ],
  "wizards": [ /* état des assistants TPLO, CBLO, … */ ],
  "client": { "platform": "web|ios", "appVersion": "0.1.0" }
}
```

### Objets (`type`)

Champs communs : `id`, `layerId` (doit exister dans `layers`), `label?`, `locked`, `visible`,
`style { color, strokeWidth, labelVisible }`, `createdAt`.

| `type`          | Géométrie                                                                                                                                                                                                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `distance`      | `a`, `b`                                                                                                                                                                                                                                                                                                  |
| `referenceLine` | `a`, `b` (ligne de référence, sans mesure affichée)                                                                                                                                                                                                                                                       |
| `angle3`        | `a`, `vertex`, `c` — angle au sommet `vertex`                                                                                                                                                                                                                                                             |
| `angle2Lines`   | `line1: [p, q]`, `line2: [p, q]`                                                                                                                                                                                                                                                                          |
| `circle`        | `center`, `radiusPx`                                                                                                                                                                                                                                                                                      |
| `area`          | `points` (≥ 3, polygone fermé implicite)                                                                                                                                                                                                                                                                  |
| `text`          | `at`, `text`                                                                                                                                                                                                                                                                                              |
| `osteotomy`     | `cut` (`polygon` \| `line` + `keepSide` \| `arc`), `transform { pivot, rotationDeg, translation }` : rotation autour de `pivot`, **puis** translation                                                                                                                                                     |
| `implant`       | `implantId`, `sizeId` (identifiants du catalogue), `catalogSnapshot` (copie figée `manufacturer`, `name`, `sizeLabel`, `reference?`, et depuis la phase 5 `shape?` + `dimensionsMm?` pour redessiner sans catalogue), `position` (centre, px image), `rotationDeg` (horaire, 0 = axe vertical), `flipped` |

### Assistants (`wizards`)

- `tplo` : `step`, `targetTpaDeg` (défaut 5), `tibialPlateau`, `mechanicalAxis`, `bladeRadiusMm`, `osteotomyObjectId`.
- `cblo`, `ccwo`, `tta`, `thr`, `angular-deformity`, `fracture` : `step` + `data` libre (typé au fil des phases 4–5).

### Catalogue d'implants (`implant-catalog.schema.json`)

`{ catalogVersion: 1, implants: ImplantDefinition[] }`. Chaque définition : `id`, `name { fr, en }`,
`manufacturer`, `type` (plaque, vis, cage TTA, broche, cerclage, cupule, tête, tige…), `shape`
(forme de dessin), `system?`, `notes?`, `sizes[] { id, label, reference?, dimensionsMm }`. Les
dimensions exigées dépendent de `shape` (p. ex. plaque : `lengthMm`, `widthMm`). Le catalogue
générique livré (`generic-implants.json`) suit ce format ; l'import CSV/JSON de l'utilisateur aussi.

Repère d'un implant : millimètres, origine au centre, axe principal le long de +y. Placement sur
l'image : miroir (x → −x) puis rotation `rotationDeg`, mise à l'échelle par `calibration.mmPerPx`,
translation à `position`.

## Versionnement

- `schemaVersion` suit SemVer. Ajout **optionnel** rétrocompatible → mineure ; tout changement
  qui casse la lecture → majeure, avec fonction de migration `migrate(plan)` dans `plan-schema`
  et en Swift.
- La base vérifie que `annotations.schema_version = plan->>'schemaVersion'`.
- Chaque enregistrement crée une nouvelle ligne `annotations` (`version` = `revision`) ;
  restaurer une version = réenregistrer son contenu comme nouvelle version (`restored_from`).
