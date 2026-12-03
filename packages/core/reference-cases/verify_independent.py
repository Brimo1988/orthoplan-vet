#!/usr/bin/env python3
"""Vérification indépendante des cas de référence de @orthoplan/core.

Recalcule chaque valeur attendue avec des formules DIFFÉRENTES de celles du moteur TypeScript
et Swift (loi des cosinus, nombres complexes, intersection de médiatrices, recherche par essai
du sens de rotation TPLO…), puis compare aux fichiers JSON. Bibliothèque standard uniquement.

Usage : python3 packages/core/reference-cases/verify_independent.py
Code de sortie 0 si tous les cas concordent, 1 sinon.
"""
from __future__ import annotations

import cmath
import glob
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


class GeoError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def c(p) -> complex:
    return complex(p["x"], p["y"])


def pt(z: complex) -> dict:
    return {"x": z.real, "y": z.imag}


# --- Formules indépendantes -------------------------------------------------------------

def angle3_law_of_cosines(a, v, cc) -> float:
    A, V, C = c(a), c(v), c(cc)
    va, vc, ac = abs(A - V), abs(C - V), abs(C - A)
    if va == 0 or vc == 0:
        raise GeoError("DEGENERATE")
    cosv = (va * va + vc * vc - ac * ac) / (2 * va * vc)
    return math.degrees(math.acos(max(-1.0, min(1.0, cosv))))


def signed_angle_complex(frm, to) -> float:
    F, T = c(frm), c(to)
    if F == 0 or T == 0:
        raise GeoError("DEGENERATE")
    # Repère y vers le bas : la phase complexe usuelle est déjà « horaire à l'écran ».
    d = math.degrees(cmath.phase(T / F))
    return 180.0 if d == -180.0 else d


def line_dir(line) -> complex:
    d = c(line[1]) - c(line[0])
    if d == 0:
        raise GeoError("DEGENERATE")
    return d


def acute_line_angle(l1, l2) -> float:
    # Orientation de chaque droite modulo 180°, puis écart ramené dans [0, 90].
    t1 = math.degrees(cmath.phase(line_dir(l1))) % 180.0
    t2 = math.degrees(cmath.phase(line_dir(l2))) % 180.0
    d = abs(t1 - t2) % 180.0
    return min(d, 180.0 - d)


def shoelace(points) -> float:
    if len(points) < 3:
        raise GeoError("INVALID_INPUT")
    s = 0.0
    for i, p in enumerate(points):
        q = points[(i + 1) % len(points)]
        s += p["x"] * q["y"] - q["x"] * p["y"]
    return abs(s) / 2


def intersect_cramer(l1, l2):
    """Droites sous forme a·x + b·y = k, résolues par Cramer."""
    def coeffs(line):
        (x1, y1), (x2, y2) = (line[0]["x"], line[0]["y"]), (line[1]["x"], line[1]["y"])
        if x1 == x2 and y1 == y2:
            raise GeoError("DEGENERATE")
        a, b = y2 - y1, x1 - x2
        return a, b, a * x1 + b * y1
    a1, b1, k1 = coeffs(l1)
    a2, b2, k2 = coeffs(l2)
    det = a1 * b2 - a2 * b1
    if abs(det) <= 1e-8 * math.hypot(a1, b1) * math.hypot(a2, b2):
        return None
    return complex((k1 * b2 - k2 * b1) / det, (a1 * k2 - a2 * k1) / det)


def circle_perpendicular_bisectors(a, b, cc):
    A, B, C = c(a), c(b), c(cc)
    m1, m2 = (A + B) / 2, (A + C) / 2
    d1, d2 = (B - A) * 1j, (C - A) * 1j  # directions des médiatrices
    l1 = [pt(m1), pt(m1 + d1)]
    l2 = [pt(m2), pt(m2 + d2)]
    if A == B or A == C:
        raise GeoError("DEGENERATE")
    z = intersect_cramer(l1, l2)
    if z is None:
        raise GeoError("DEGENERATE")
    return z, abs(z - A)


def check_geometric_fit(points, center: complex, r: float) -> None:
    """Condition nécessaire d'optimalité : gradient nul de Σ(dᵢ − r)²."""
    gx = gy = gr = 0.0
    for p in points:
        z = c(p) - center
        d = abs(z)
        e = d - r
        gx += -2 * e * z.real / d
        gy += -2 * e * z.imag / d
        gr += -2 * e
    if max(abs(gx), abs(gy), abs(gr)) > 1e-6:
        raise AssertionError(f"gradient non nul ({gx}, {gy}, {gr}) : pas un optimum géométrique")


def fragment(t, p) -> complex:
    rot = cmath.exp(1j * math.radians(t["rotationDeg"]))
    return (c(p) - c(t["pivot"])) * rot + c(t["pivot"]) + c(t["translation"])


def fragment_inverse(t, p) -> complex:
    rot = cmath.exp(-1j * math.radians(t["rotationDeg"]))
    return (c(p) - c(t["translation"]) - c(t["pivot"])) * rot + c(t["pivot"])


def tpa_axis_frame(plateau, axis) -> float:
    """Repère tourné pour que l'axe pointe vers +y (distal) ; TPA = atan(Δy / |Δx|)."""
    d = line_dir(axis)
    v = line_dir(plateau)
    # v exprimé dans le repère de l'axe : along = Re(v·conj(d̂)), across = |Im(v·conj(d̂))|
    local = v * (d / abs(d)).conjugate()
    along, across = local.real, abs(local.imag)
    return math.degrees(math.atan2(along, across))


def tplo_trial(inp):
    plateau, axis = inp["tibialPlateau"], inp["mechanicalAxis"]
    target = inp.get("targetTpaDeg", 5)
    center = inp["osteotomyCenter"]
    tpa = tpa_axis_frame(plateau, axis)
    if abs(tpa) == 90.0:  # plateau parallèle à l'axe : sens de rotation indéterminé
        raise GeoError("DEGENERATE")
    delta = tpa - target

    def rot(p, deg):
        return pt((c(p) - c(center)) * cmath.exp(1j * math.radians(deg)) + c(center))

    # Essai des deux sens : on garde celui qui atteint la cible.
    best = None
    for sign in (1, -1):
        deg = sign * delta
        rp = [rot(plateau[0], deg), rot(plateau[1], deg)]
        res = tpa_axis_frame(rp, axis)
        if best is None or abs(res - target) < abs(best[1] - target):
            best = (deg, res, rp)
    deg, res, rp = best
    predicted = tpa_axis_frame(rp, [rot(axis[0], deg), axis[1]])
    out = {"tpaDeg": tpa, "rotationDeg": deg, "resultingTpaDeg": res, "predictedTpaDeg": predicted}
    if "bladeRadiusMm" in inp:
        r = inp["bladeRadiusMm"]
        half = math.radians(abs(deg)) / 2
        out["chordMm"] = 2 * r * math.sin(half)
        out["arcMm"] = r * math.radians(abs(deg))
    return out


# --- Répartiteur -------------------------------------------------------------------------

def compute(fn: str, i: dict):
    if fn == "distancePx":
        return {"px": math.dist((i["a"]["x"], i["a"]["y"]), (i["b"]["x"], i["b"]["y"]))}
    if fn == "distanceMm":
        if i["mmPerPx"] <= 0:
            raise GeoError("INVALID_INPUT")
        return {"mm": abs(c(i["b"]) - c(i["a"])) * i["mmPerPx"]}
    if fn == "calibrateLine":
        if i["knownLengthMm"] <= 0:
            raise GeoError("INVALID_INPUT")
        d = abs(c(i["b"]) - c(i["a"]))
        if d == 0:
            raise GeoError("DEGENERATE")
        return {"mmPerPx": i["knownLengthMm"] / d}
    if fn == "calibrateSphere":
        pts = i["points"]
        if len(pts) < 3:
            raise GeoError("INVALID_INPUT")
        z, r = circle_perpendicular_bisectors(pts[0], pts[1], pts[2])
        for p in pts:  # cas construits : tous les points sur le même cercle
            assert abs(abs(c(p) - z) - r) < 1e-9, "point hors du cercle"
        return {"mmPerPx": i["diameterMm"] / (2 * r), "center": pt(z), "radiusPx": r}
    if fn == "angle3Deg":
        return {"deg": angle3_law_of_cosines(i["a"], i["vertex"], i["c"])}
    if fn == "signedAngleDeg":
        return {"deg": signed_angle_complex(i["from"], i["to"])}
    if fn == "angleBetweenLinesDeg":
        return {"deg": acute_line_angle(i["line1"], i["line2"])}
    if fn == "angleBetweenSegmentsDeg":
        return {"deg": abs(signed_angle_complex(pt(line_dir(i["line1"])), pt(line_dir(i["line2"]))))}
    if fn == "polygonAreaPx2":
        return {"px2": shoelace(i["points"])}
    if fn == "polygonAreaMm2":
        return {"mm2": shoelace(i["points"]) * i["mmPerPx"] ** 2}
    if fn == "circleFrom3Points":
        z, r = circle_perpendicular_bisectors(i["a"], i["b"], i["c"])
        return {"center": pt(z), "radiusPx": r}
    if fn == "fitCircle":
        pts = [c(p) for p in i["points"]]
        if len(pts) < 3:
            raise GeoError("INVALID_INPUT")
        # Points tous alignés (aire de chaque triangle p0, p1, pk nulle) : aucun cercle.
        if all(abs(((pk - pts[0]) * (pts[1] - pts[0]).conjugate()).imag) < 1e-9 for pk in pts):
            raise GeoError("DEGENERATE")
        return None  # valeur attendue construite analytiquement ; vérifiée par check_geometric_fit
    if fn == "lineIntersection":
        z = intersect_cramer(i["line1"], i["line2"])
        return None if z is None else {"point": pt(z)}
    if fn == "applyFragmentTransform":
        return {"point": pt(fragment(i["transform"], i["point"]))}
    if fn == "applyInverseFragmentTransform":
        return {"point": pt(fragment_inverse(i["transform"], i["point"]))}
    if fn == "cora":
        z = intersect_cramer(i["proximalAxis"], i["distalAxis"])
        if z is None:
            return None
        s = signed_angle_complex(pt(line_dir(i["proximalAxis"])), pt(line_dir(i["distalAxis"])))
        return {"point": pt(z), "angulationDeg": abs(s), "signedAngulationDeg": s}
    if fn == "tibialPlateauAngleDeg":
        return {"deg": tpa_axis_frame(i["tibialPlateau"], i["mechanicalAxis"])}
    if fn == "planTploRotation":
        return tplo_trial(i)
    if fn == "rotationChordMm":
        return {"mm": 2 * i["radiusMm"] * math.sin(math.radians(abs(i["rotationDeg"])) / 2)}
    raise KeyError(f"fonction inconnue : {fn}")


def flatten(obj, prefix=""):
    out = {}
    for k, v in obj.items():
        key = f"{prefix}{k}"
        if isinstance(v, dict):
            out.update(flatten(v, key + "."))
        else:
            out[key] = v
    return out


def main() -> int:
    failures = 0
    total = 0
    for path in sorted(glob.glob(os.path.join(HERE, "*.json"))):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        for case in data["cases"]:
            total += 1
            label = f"{os.path.basename(path)} › {case['name']}"
            expected = case["expected"]
            tol = case["tolerance"]
            try:
                actual = compute(case["fn"], case["input"])
                if case["fn"] == "fitCircle":
                    e = flatten(expected)
                    check_geometric_fit(case["input"]["points"],
                                        complex(e["center.x"], e["center.y"]), e["radiusPx"])
                    continue
            except GeoError as err:
                if isinstance(expected, dict) and expected.get("error") == err.code:
                    continue
                print(f"ÉCHEC {label} : erreur {err.code} inattendue")
                failures += 1
                continue
            except AssertionError as err:
                print(f"ÉCHEC {label} : {err}")
                failures += 1
                continue
            if expected is None or actual is None:
                if expected is not actual:
                    print(f"ÉCHEC {label} : attendu {expected}, obtenu {actual}")
                    failures += 1
                continue
            if "error" in expected:
                print(f"ÉCHEC {label} : erreur {expected['error']} attendue, obtenu {actual}")
                failures += 1
                continue
            flat_a = flatten(actual)
            for key, ev in flatten(expected).items():
                av = flat_a.get(key)
                if av is None or abs(av - ev) > tol:
                    print(f"ÉCHEC {label} : {key} attendu {ev}, recalculé {av} (tolérance {tol})")
                    failures += 1
    print(f"{total - failures}/{total} cas confirmés par le calcul indépendant.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
