import config from "./vitest.config.ts";

// The oracle framework registers its tests through vitest: inlined, it imports the same vitest
// as the oracle file under this package's resolve conditions.
export default {
	...config,
	test: {
		...config.test,
		include: ["test/**/*.oracle.ts"],
		server: { deps: { inline: [/@derive-dashboards\//u, /@tanstack\/oracles/u] } },
		maxWorkers: 1,
	},
};
