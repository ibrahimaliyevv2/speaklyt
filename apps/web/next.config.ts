import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  // Monorepo: trace dependencies from the repo root so the standalone build
  // includes packages/shared and hoisted node_modules.
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["@speaklyt/shared"],
  serverExternalPackages: ["@node-rs/argon2", "pdfkit", "embedded-postgres"],
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
