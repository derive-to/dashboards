import oracles from "@tanstack/eslint-plugin-oracles";
import parser from "@typescript-eslint/parser";

export default [
	oracles.configs.recommended,
	oracles.configs.production,
	{ files: ["**/*.{ts,tsx}"], languageOptions: { parser } },
];
