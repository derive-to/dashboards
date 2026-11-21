import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: ["./src/index.ts", "./src/testing/index.ts", "./src/mcp/index.ts", "./src/node/index.ts"],
	// Core is a private workspace package: its imports stay imports, which the assembly points at
	// `derive-dashboards/core`, never a second copy inside the server.
	deps: { neverBundle: ["vitest", /^@derive-to\/dashboards-/u] },
	unbundle: true,
	treeshake: true,
	clean: true,
});
