import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: [
			"test/**/*.test.ts",
			"laws/**/*.test.ts",
			"proofs/**/*.proof.ts",
			"conformance/**/*.test.ts",
		],
		typecheck: { include: ["test/**/*.test-d.ts"] },
		// PGlite (laws, conformance) boots in seconds on a machine `pnpm -r run test` shares with
		// the other packages: half the cores, and a minute for a hook or a test.
		maxWorkers: "50%",
		hookTimeout: 60_000,
		testTimeout: 60_000,
	},
});
