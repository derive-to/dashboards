import { defineConfig } from "vitest/config";

/** Tests read core's source, not its last build. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		environment: "happy-dom",
		include: ["test/**/*.test.tsx"],
		server: { deps: { inline: [/@derive-dashboards\//u] } },
	},
});
