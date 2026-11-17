import { defineConfig } from "vitest/config";

/** Tests read core's source, not its last build. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		environment: "happy-dom",
		include: ["test/**/*.test.tsx"],
		// A poll waits for the screen to settle. A second is enough alone, but the packages' suites
		// run side by side, and on a busy machine a poll that would have passed timed out.
		expect: { poll: { timeout: 5000 } },
		server: { deps: { inline: [/@derive-dashboards\//u] } },
	},
});
