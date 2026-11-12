import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: ["./src/index.ts", "./src/adapter/index.ts", "./src/testing/index.ts"],
	deps: { neverBundle: ["vitest"] },
	unbundle: true,
	treeshake: true,
	clean: true,
});
