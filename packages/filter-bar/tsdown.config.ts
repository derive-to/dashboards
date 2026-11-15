import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: ["./src/index.ts"],
	// One file, so the client directive covers every component in it.
	outputOptions: { banner: '"use client";' },
	deps: { neverBundle: [/^@derive-to\/dashboards-/u] },
	treeshake: true,
	clean: true,
});
