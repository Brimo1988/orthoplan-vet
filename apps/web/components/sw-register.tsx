"use client";
import { useEffect } from "react";
import { assetPath } from "@/lib/routes";

/** Enregistre le service worker en production seulement (le rechargement à chaud reste intact). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(assetPath("/sw.js")).catch(() => undefined);
  }, []);
  return null;
}
