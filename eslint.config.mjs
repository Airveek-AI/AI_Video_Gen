import { defineConfig, globalIgnores } from "eslint/config";
import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

export default defineConfig(
  ...coreWebVitals,
  ...typescript,
  { files: ["**/*.ts", "**/*.tsx"], rules: { "@typescript-eslint/no-explicit-any": "error" } },
  globalIgnores([".next/**", "out/**", "next-env.d.ts", ".claude/**", "sandbox/dist/**"]),
);
