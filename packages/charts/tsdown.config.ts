import { defineConfig } from "tsdown";

export default defineConfig({
	dts: true,
	format: ["esm"],
	entry: ["./src/index.ts"],
	unbundle: true,
	treeshake: true,
	// A constant is read from the module that names it, not written in where it is read: written
	// in, it left an import of that module bound to nothing, which a host's bundler warns of
	// against the package's `"sideEffects": false`.
	inputOptions: { optimization: { inlineConst: false } },
	clean: true,
});
