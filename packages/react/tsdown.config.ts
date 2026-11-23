import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	// The client is an entry of its own: plain TypeScript, which the Vue package reads without
	// the components.
	entry: ["./src/index.ts", "./src/client.ts"],
	unbundle: true,
	treeshake: true,
	clean: true,
});
