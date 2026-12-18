import type { NextConfig } from "next";

// The online demo (NEXT_PUBLIC_BLINDSPOT_DEMO=1) reads demo-data/ and spawns Stockfish from paths the
// file tracer can't see, so they are added to the server bundle by hand.
const demo = process.env.NEXT_PUBLIC_BLINDSPOT_DEMO === "1";

const nextConfig: NextConfig = {
  ...(demo && {
    outputFileTracingIncludes: {
      "/**/*": ["./demo-data/**/*", "./node_modules/stockfish/bin/stockfish-19-lite-single.*"],
    },
  }),
  // Never ship local player data, the local Lc0/Maia engines or the Stockfish builds the server doesn't run
  // (the full NNUE build alone is 99 MB): the tracer sees their folders through runtime path joins.
  outputFileTracingExcludes: {
    "/**/*": [
      "./data/**/*",
      "./engines/**/*",
      ...(demo ? ["./node_modules/stockfish/bin/stockfish-19.*", "./node_modules/stockfish/bin/stockfish-19-single.*",
        "./node_modules/stockfish/bin/stockfish-19-lite.*", "./node_modules/stockfish/bin/stockfish-19-asm.js"] : []),
    ],
  },
  cacheComponents: true,
  partialPrefetching: true,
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
