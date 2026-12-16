import type { MetadataRoute } from "next";

/** Lets the app be added to a phone or computer home screen and open full screen, with its own icon badge. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Intervolt ECMS",
    short_name: "Intervolt",
    description: "Intervolt Electric — jobs, work orders, timesheets and messages",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1e3962",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
