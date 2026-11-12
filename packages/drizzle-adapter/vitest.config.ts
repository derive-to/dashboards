import { defineConfig } from "vitest/config";

/** Tests read core's source, not its last build, so a change there is seen at once. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		include: ["test/**/*.test.ts"],
		server: { deps: { inline: [/@derive-dashboards\//u, /derive-dashboards/u] } },
	},
});
