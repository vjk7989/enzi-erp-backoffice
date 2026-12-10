import type { NextConfig } from "next";

// GitHub Pages build (ADR-029): a static site under /enzi-erp-backoffice. Otherwise the normal app.
const pages = process.env.GITHUB_PAGES === "1";
const base = "/enzi-erp-backoffice";

const nextConfig: NextConfig = {
  transpilePackages: ["@enzi/ui"],
  ...(pages ? { output: "export", basePath: base, assetPrefix: base, trailingSlash: true, images: { unoptimized: true } } : {}),
};

export default nextConfig;
