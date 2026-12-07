import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	// The client is an entry of its own: plain TypeScript, which the Vue package reads without
	// the components. So are the number writers, which a data page's filling step reads in Node
	// with no React installed.
	entry: ["./src/index.ts", "./src/client.ts", "./src/write.ts"],
	unbundle: true,
	treeshake: true,
	clean: true,
});
