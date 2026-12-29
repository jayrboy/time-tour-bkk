import securityHeaders from "./security-headers.json";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
          },
        ],
      },
    ];
  },
  async redirects() {
    const panels: Record<string, string> = {
      tours: "tours",
      reviews: "reviews",
      booking: "booking",
      "booking/success": "list",
      "my-trips": "list",
      notifications: "notifications",
      chat: "chat",
    };
    ["ayutthaya", "bangkok", "pattaya"].forEach((slug, index) => {
      panels["tours/" + slug] = panels["tours/" + slug + "-demo"] =
        "detail&trip=" + index;
    });
    const routes = ["", "en", "th"].flatMap((lang) => {
      const prefix = lang ? "/" + lang : "";
      const list = Object.entries(panels).map(([path, panel]) => ({
        source: prefix + "/" + path,
        destination: "/?panel=" + panel + (lang ? "&lang=" + lang : ""),
        permanent: false,
      }));
      if (lang)
        list.push(
          { source: prefix, destination: "/?lang=" + lang, permanent: false },
          {
            source: prefix + "/admin",
            destination: "/admin?lang=" + lang,
            permanent: false,
          },
        );
      return list;
    });
    return [
      ...routes,
      ...["", "en", "th"].flatMap((lang) =>
        [
          "operations",
          "tours",
          "master-data",
          "pricing",
          "notifications",
          "notifications/templates",
          "notifications/rules",
          "notifications/deliveries",
          "email",
          "storage",
          "announcements",
          "qr-codes",
          "inbox",
          "developer/settings",
          "developer/history",
          "developer/integrations",
          "access",
        ].map((area) => ({
          source: (lang ? "/" + lang : "") + "/admin/" + area,
          destination: "/admin?area=" + area + (lang ? "&lang=" + lang : ""),
          permanent: false,
        })),
      ),
    ];
  },
  // A per-request CSP nonce requires a dynamically rendered HTML shell.
  cacheComponents: false,
  partialPrefetching: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
