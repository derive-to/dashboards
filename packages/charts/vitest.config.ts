import { defineConfig } from "vitest/config";

/**
 * A law draws a hundred charts, so it is given longer than an example before it counts as stuck.
 * Tests read core's source, not its last build.
 */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		include: ["test/**/*.test.ts", "laws/**/*.laws.test.ts"],
		testTimeout: 60_000,
	},
});
