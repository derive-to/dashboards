import { defineConfig } from "vitest/config";

/** A law draws a hundred charts, so it is given longer than an example before it counts as stuck. */
export default defineConfig({
	test: {
		include: ["test/**/*.test.ts", "laws/**/*.laws.test.ts"],
		testTimeout: 60_000,
	},
});
