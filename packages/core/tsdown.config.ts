import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: [
		"./src/index.ts",
		"./src/oracle/index.ts",
		"./src/schema/index.ts",
		"./src/engine/index.ts",
	],
	unbundle: true,
	treeshake: true,
	clean: true,
});
