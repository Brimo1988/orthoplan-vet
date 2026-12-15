import type { MetadataRoute } from "next";
import { assetPath } from "@/lib/routes";

// Statique : requis par l'export GitHub Pages, sans effet sur le serveur.
export const dynamic = "force-static";

// Manifeste PWA (installable). Le service worker hors ligne arrive avec l'atelier (Phase 3).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OrthoPlan Vet",
    short_name: "OrthoPlan",
    description: "Planification préopératoire orthopédique pour chiens et chats",
    lang: "fr-CA",
    start_url: assetPath("/"),
    display: "standalone",
    background_color: "#0A0C0F",
    theme_color: "#1B6670",
    icons: [{ src: assetPath("/icon.svg"), sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
