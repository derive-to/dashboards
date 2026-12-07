import { defineConfig } from "vitest/config";

/**
 * The library's own files, which are read through Vite, built or not: a path through a
 * `derive-dashboards` folder with no `node_modules` after it. A checkout whose own folder has
 * that name then does not pull every dependency in with it (PGlite, read through Vite under
 * happy-dom, cannot find its own files).
 */
const LIBRARY = /[\\/]derive-dashboards[\\/](?!.*[\\/]node_modules[\\/])/u;

/**
 * Tests read the library's source, not its last build, so a change there is seen at once: the
 * server through its dev-source condition, and each published subpath (`derive-dashboards/core`,
 * `/react`, ...) through the workspace package it is built from.
 */
export default defineConfig({
	resolve: {
		conditions: ["dev-source"],
		alias: [
			{
				find: /^derive-dashboards\/(core|react|cli|page|charts-react)(\/[a-z]+)?$/u,
				replacement: "@derive-to/dashboards-$1$2",
			},
		],
	},
	ssr: { resolve: { conditions: ["dev-source"] } },
	test: {
		include: ["test/**/*.test.{ts,tsx}"],
		server: { deps: { inline: [/@derive-to\//u, LIBRARY] } },
	},
});
