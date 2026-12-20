import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Ne jamais journaliser les arguments des actions serveur (mots de passe, données).
  logging: { serverFunctions: false },
  experimental: {
    // L'espace connecté dépend de la session : on ne valide « instantané » que
    // les segments qui le demandent explicitement.
    instantInsights: { validationLevel: "manual-warning" },
    // Logos (2 Mo) envoyés par action serveur ; les fichiers de données passent
    // directement vers le stockage par URL signée.
    serverActions: { bodySizeLimit: "3mb" },
  },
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
