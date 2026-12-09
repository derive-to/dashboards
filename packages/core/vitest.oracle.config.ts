import config from "./vitest.config";

export default {
	...config,
	test: {
		...config.test,
		include: ["test/**/*.oracle.ts"],
		maxWorkers: 1,
	},
};
