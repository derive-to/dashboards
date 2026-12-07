import { defineConfig } from "vitest/config";

/** Tests read the workspace packages' source, not their last build. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		environment: "happy-dom",
		include: ["test/**/*.test.{ts,tsx}", "laws/**/*.laws.test.{ts,tsx}"],
		testTimeout: 30_000,
		server: { deps: { inline: [/@derive-to\//u] } },
	},
});
