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
	},
});
