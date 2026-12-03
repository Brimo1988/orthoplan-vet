import root from "../../eslint.config.mjs";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  ...root,
  { ignores: ["next-env.d.ts"] },
  reactHooks.configs.flat["recommended-latest"] ?? reactHooks.configs["recommended-latest"],
  { files: ["**/*.tsx"], languageOptions: { globals: { ...globals.browser } } },
  { files: ["public/sw.js"], languageOptions: { globals: { ...globals.serviceworker } } },
];
