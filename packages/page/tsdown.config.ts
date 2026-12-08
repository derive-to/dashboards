import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: ["./src/index.ts", "./src/fill/index.ts", "./src/open-artifact/index.ts"],
	unbundle: true,
	treeshake: true,
	clean: true,
});
