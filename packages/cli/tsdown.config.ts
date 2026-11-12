import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: ["./src/index.ts", "./src/bin.ts"],
	unbundle: true,
	treeshake: true,
	clean: true,
});
