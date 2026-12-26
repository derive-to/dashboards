import { defineConfig } from "vitest/config";

/** Tests read the library's source, as the Acme example's do (see its config). */
const LIBRARY = /[\\/]derive-dashboards[\\/](?!.*[\\/]node_modules[\\/])/u;

export default defineConfig({
	resolve: {
		conditions: ["dev-source"],
		alias: [
			{ find: "derive-dashboards/kinds", replacement: "@derive-to/dashboards-core/kinds" },
			{ find: /^derive-dashboards\/(core|react)$/u, replacement: "@derive-to/dashboards-$1" },
		],
	},
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		include: ["*.test.{ts,tsx}"],
		server: { deps: { inline: [/@derive-to\//u, LIBRARY] } },
	},
});
