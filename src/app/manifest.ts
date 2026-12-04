import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Aster Learning",
    short_name: "Aster",
    description: "Thoughtful, practical learning for curious people.",
    start_url: "/inquiry/connection",
    scope: "/",
    display: "standalone",
    background_color: "#f8f7f2",
    theme_color: "#315b49",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
