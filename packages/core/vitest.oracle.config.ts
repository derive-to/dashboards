import config from "./vitest.config.ts";

export default {
	...config,
	test: {
		...config.test,
		include: ["test/**/*.oracle.ts"],
		maxWorkers: 1,
	},
};
