/** Plan réaliste partagé par les tests de la phase 6 (jamais importé par le code de l'app). */
import { GENERIC_IMPLANT_CATALOG, Plan } from "@orthoplan/plan-schema";
import { buildLibrary, createImplantObject, implantLayerId } from "@/lib/implants/library";
import { addObject, createPlan, setCalibration } from "@/lib/workshop/plan-ops";
import { placeTploCenter, writeWizard, computeWizard, readWizard } from "@/lib/workshop/wizards";

const NOW = "2026-12-08T10:00:00.000Z";
const deg = (d: number) => (d * Math.PI) / 180;
export const plate = GENERIC_IMPLANT_CATALOG.implants.find((i) => i.id === "gen-plate-3.5")!;
void buildLibrary;

export function samplePlan(opts: { calibrated?: boolean; overlap?: boolean } = {}): Plan {
  const { calibrated = true, overlap = true } = opts;
  let n = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  let plan = createPlan(
    {
      id: "r0000000-0000-4000-8000-000000000001".replace("r", "a"),
      caseId: "c0000000-0000-4000-8000-000000000001",
      widthPx: 1200,
      heightPx: 900,
      view: "ML",
      laterality: "left",
    },
    { appVersion: "test", layerNames: ["Mesures", "Ostéotomie", "Implants"], now: NOW, newId },
  );
  if (calibrated)
    plan = setCalibration(plan, {
      a: { x: 100, y: 100 },
      b: { x: 100, y: 300 },
      knownLengthMm: 100,
      mmPerPx: 0.5,
      method: "line",
    });
  plan = addObject(plan, {
    id: newId(),
    layerId: plan.layers[0]!.id,
    type: "distance",
    label: "Longueur tibiale",
    locked: false,
    visible: true,
    style: { color: "#FFD166", strokeWidth: 2, labelVisible: true },
    createdAt: NOW,
    a: { x: 200, y: 200 },
    b: { x: 200, y: 600 },
  });
  const t = deg(24);
  plan = writeWizard(plan, "tplo", {
    points: {
      plateau: [
        { x: 500, y: 300 },
        { x: 500 - Math.cos(t) * 100, y: 300 + Math.sin(t) * 100 },
      ],
      axis: [
        { x: 480, y: 310 },
        { x: 480, y: 900 },
      ],
    },
    params: { targetTpa: 5, bladeRadius: 24 },
  });
  const ctx = {
    newId,
    now: NOW,
    osteotomyLayerId: plan.layers[1]!.id,
    implantLayerId: plan.layers[2]!.id,
  };
  plan = placeTploCenter(plan, { x: 470, y: 340 }, ctx);
  plan = computeWizard("tplo", plan)!.apply!(plan, ctx).plan;
  void readWizard;
  const implant = (id: string, x: number, rotationDeg = 0) =>
    createImplantObject({
      def: plate,
      size: plate.sizes[0]!,
      name: plate.name.fr,
      at: { x, y: 500 },
      layerId: implantLayerId(plan, plan.layers[2]!.id),
      id,
      now: NOW,
      rotationDeg,
    });
  plan = addObject(plan, implant("impl-a", 700));
  plan = addObject(plan, implant("impl-b", overlap ? 705 : 1000, overlap ? 90 : 0));
  return Plan.parse({ ...plan, revision: 3 });
}
