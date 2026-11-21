import { defineConfig } from "vitest/config";

/** Tests read core's source, not its last build. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		environment: "happy-dom",
		include: ["test/**/*.test.tsx"],
		setupFiles: ["test/setup.ts"],
		// A poll waits for the screen to settle. A second is enough alone, but the packages' suites
		// run side by side, and on a busy machine a poll that would have passed timed out.
		// A test holds several polls, so it gets more than one poll's time.
		expect: { poll: { timeout: 5000 } },
		testTimeout: 30_000,
		server: { deps: { inline: [/@derive-dashboards\//u] } },
	},
});
