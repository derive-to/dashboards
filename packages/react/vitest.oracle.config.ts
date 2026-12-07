import config from "./vitest.config.ts";

export default {
	...config,
	test: {
		...config.test,
		include: ["test/**/*.oracle.tsx"],
		maxWorkers: 1,
	},
};
