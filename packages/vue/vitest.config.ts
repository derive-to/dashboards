import { defineConfig } from "vitest/config";

/** Tests read the workspace packages' source, not their last build. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		environment: "happy-dom",
		include: ["test/**/*.test.{ts,tsx}"],
		// A poll waits for the screen to settle, and the packages' suites run side by side.
		expect: { poll: { timeout: 5000 } },
		testTimeout: 30_000,
	},
});
