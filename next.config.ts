import type { NextConfig } from "next";

// STATIC_EXPORT=1 (scripts/build-pages.sh) builds the read-only GitHub Pages copy into ./out,
// served under NEXT_PUBLIC_BASE_PATH. The normal (Vercel) build is unaffected.
const staticExport = process.env.STATIC_EXPORT === "1";
const basePath = staticExport ? process.env.NEXT_PUBLIC_BASE_PATH || "" : "";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // libSQL ships native bindings for file: URLs; keep it out of the server bundle.
  serverExternalPackages: ["@libsql/client", "libsql"],
  ...(staticExport ? { output: "export" as const, basePath, assetPrefix: basePath || undefined, trailingSlash: true, images: { unoptimized: true } } : {}),
};

export default nextConfig;
