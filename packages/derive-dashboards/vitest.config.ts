import { defineConfig } from "vitest/config";

/**
 * Tests read core's source, not its last build, so a change there is seen at once. Each file
 * boots its own PGlite, a WebAssembly Postgres that takes seconds to start on a busy machine:
 * `pnpm -r run test` runs this package beside the others, so it takes half the cores and gives
 * a boot (in a hook or a test) a minute, not vitest's 10 and 5 seconds.
 */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		include: ["test/**/*.test.ts"],
		server: { deps: { inline: [/@derive-dashboards\//u] } },
		maxWorkers: "50%",
		hookTimeout: 60_000,
		testTimeout: 60_000,
	},
});
