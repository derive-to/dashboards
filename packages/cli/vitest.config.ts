import { defineConfig } from "vitest/config";

/** Tests read core's source, not its last build, so a change there is seen at once. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		include: ["test/**/*.test.ts"],
		// A file's first test loads core's source and may start a database: three to five
		// seconds here, and past the default five on a busy runner.
		testTimeout: 30_000,
		server: { deps: { inline: [/@derive-dashboards\//u, /derive-dashboards/u] } },
	},
});
