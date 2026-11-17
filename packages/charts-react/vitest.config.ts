import { defineConfig } from "vitest/config";

/** Tests read the workspace packages' source, not their last build. */
export default defineConfig({
	resolve: { conditions: ["dev-source"] },
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		environment: "happy-dom",
		include: ["test/**/*.test.tsx"],
		server: { deps: { inline: [/@derive-dashboards\//u] } },
	},
});
