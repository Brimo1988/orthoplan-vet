"use client";
import { useEffect } from "react";

/** Enregistre le service worker en production seulement (le rechargement à chaud reste intact). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}
