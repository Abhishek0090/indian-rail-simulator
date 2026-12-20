import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated copy-paste setup script.
    "barricade-run-share/**",
    ".sync-backup/**",
    // Generated YouTube Playables bundles (npm run playables).
    "playables/**",
    "crazygames/**",
  ]),
]);

export default eslintConfig;
