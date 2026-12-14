// ESLint = a "spell checker for code". It finds bugs and bad patterns
// (unused variables, accidental `any`, unreachable code...) BEFORE you run anything.
//
// This is the modern "flat config" format (ESLint 9+): one file exporting an array.
// Each object in the array is a layer of rules; later layers override earlier ones.

import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettierConfig from "eslint-config-prettier";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  // 1. Never lint generated or third-party code.
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**"],
  },

  // 2. ESLint's recommended rules for plain JavaScript.
  js.configs.recommended,

  // 3. typescript-eslint's recommended rules for TypeScript.
  ...tseslint.configs.recommended,

  // 4. Our own project-wide settings.
  {
    languageOptions: {
      // Tell ESLint our code runs in Node.js (so `process`, `__dirname` are known).
      globals: globals.node,
    },
    rules: {
      // Unused variables are usually bugs. Allow them only if prefixed with "_"
      // (common for Express' `next` or `_req` params that we must accept but don't use).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // Plain console.log is fine while learning; we'll add a real logger in Phase 2.
      "no-console": "off",
    },
  },

  // 5. Test files: Jest provides describe/it/expect as globals.
  {
    files: ["**/test/**/*.ts"],
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
  },

  // 6. Frontend: runs in the BROWSER (window, document, localStorage...) and uses
  //    React hooks, whose rules ("only call hooks at the top level", "list every
  //    dependency of useEffect") catch some of the most common React bugs.
  {
    files: ["frontend/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs["recommended-latest"].rules,
  },

  // 7. MUST be last: turns OFF every ESLint rule that is about formatting,
  //    because Prettier owns formatting. This stops the two tools from fighting.
  prettierConfig,
);
