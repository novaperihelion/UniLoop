import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "UniLoop — Campus Cab Pooling",
    short_name: "UniLoop",
    description: "Find college students travelling to the airport or railway station at the same time and split the cab fare.",
    start_url: "/",
    display: "standalone",
    background_color: "#eaf3ff",
    theme_color: "#1a73e8",
    icons: [
      {
        src: "/icon",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
