"use client";
/**
 * Atelier de planification plein écran : charge la radiographie et son dernier plan, puis
 * affiche l'éditeur.
 */
import type { Plan } from "@orthoplan/plan-schema";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { qk, useRepository } from "@/lib/data/repository-context";
import type { RadiographRecord } from "@/lib/domain/case";
import { APP_VERSION } from "@/lib/version";
import { DEFAULT_LAYER_NAMES, createPlan } from "@/lib/workshop/plan-ops";
import { useImplantExtension } from "./implants";
import { usePlanningExtension } from "./planning";
import { WorkshopEditor, combineExtensions } from "./workshop-editor";
import { caseHref } from "@/lib/routes";

export { APP_VERSION };

function useHtmlImage(url: string | undefined) {
  const [state, setState] = useState<{ url?: string; img?: HTMLImageElement; error?: boolean }>({});
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => setState({ url, img });
    img.onerror = () => setState({ url, error: true });
    img.src = url;
  }, [url]);
  return state.url === url ? state : {};
}

export default function Workshop({ caseId, radioId }: { caseId: string; radioId: string }) {
  const t = useTranslations("workshop");
  const repo = useRepository();
  const radios = useQuery({
    queryKey: qk.radiographs(caseId),
    queryFn: () => repo.listRadiographs(caseId),
  });
  const radio = radios.data?.find((r) => r.id === radioId);
  const planQ = useQuery({
    queryKey: ["plan", radioId],
    queryFn: () => repo.getLatestPlan(radioId),
    enabled: !!radio,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const urlQ = useQuery({
    queryKey: ["radiograph-url", radioId],
    queryFn: () => repo.radiographUrl(radio as RadiographRecord, "display"),
    enabled: !!radio,
    staleTime: 4 * 60_000,
  });
  const image = useHtmlImage(urlQ.data);

  let message: string | null = null;
  if (radios.isSuccess && !radio) message = t("notFound");
  else if (planQ.isError) message = t("loadError");
  else if (urlQ.isError || image.error) message = t("imageError");

  if (message) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-canvas p-6 text-center">
        <p role="alert">{message}</p>
        <Link href={caseHref(caseId)} className="text-primary underline">
          {t("backToCase")}
        </Link>
      </div>
    );
  }
  if (!radio || !planQ.isSuccess || !image.img) {
    return (
      <div className="flex h-dvh items-center justify-center bg-canvas text-muted" role="status">
        {t("loading")}
      </div>
    );
  }
  return <Ready radio={radio} saved={planQ.data} image={image.img} />;
}

function Ready({
  radio,
  saved,
  image,
}: {
  radio: RadiographRecord;
  saved: Plan | null;
  image: HTMLImageElement;
}) {
  const t = useTranslations("workshop");
  const [initial] = useState<Plan>(
    () =>
      saved ??
      createPlan(radio, {
        appVersion: APP_VERSION,
        layerNames: DEFAULT_LAYER_NAMES.map((k) => t(`layerNames.${k}`)),
      }),
  );
  const planning = usePlanningExtension(image);
  const implants = useImplantExtension();
  const extension = useMemo(() => combineExtensions(planning, implants), [planning, implants]);
  return (
    <WorkshopEditor
      radio={radio}
      extension={extension}
      initialPlan={initial}
      initialRevision={saved?.revision ?? 0}
      initiallySaved={!!saved}
      image={image}
    />
  );
}
