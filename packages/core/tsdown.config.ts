import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: [
		"./src/index.ts",
		"./src/oracle/index.ts",
		"./src/schema/index.ts",
		"./src/engine/index.ts",
		"./src/local/index.ts",
		"./src/conformance/index.ts",
		"./src/kinds/entry.ts",
		"./src/query/drill/internal.ts",
	],
	unbundle: true,
	treeshake: true,
	clean: true,
});
