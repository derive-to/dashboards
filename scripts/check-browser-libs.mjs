// The browser entries bring neither the calendar library (Temporal) nor the decimal library
// (big.js): core reads text time and exact text without them (`time/text-time.ts`,
// `exact/text.ts`, `exact/stored.ts`), so a page that only draws answers loads neither. A
// library counts when it puts bytes in the bundle, not when it is merely parsed: esbuild parses
// every module a barrel names and drops what nothing uses.
//
//   node scripts/check-browser-libs.mjs    (after pnpm build and node scripts/assemble.mjs)

import { build } from "esbuild";

const PEERS = ["react", "react-dom", "react/jsx-runtime", "recharts"];
const ENTRIES = [
	"derive-dashboards/react",
	"derive-dashboards/charts-react",
	"derive-dashboards/charts",
];
const LIBRARIES = [/[\\/]temporal-polyfill[\\/]/u, /[\\/]big\.js[\\/]/u];

/** @param {string} entry */
async function libraryBytes(entry) {
	const result = await build({
		stdin: { contents: `export * from "${entry}";`, resolveDir: "examples/acme" },
		bundle: true,
		write: false,
		minify: true,
		format: "esm",
		platform: "browser",
		external: PEERS,
		logLevel: "silent",
		metafile: true,
		outfile: "out.js",
	});
	return Object.values(result.metafile.outputs).flatMap((output) =>
		Object.entries(output.inputs)
			.filter(([path, input]) => input.bytesInOutput > 0 && LIBRARIES.some((l) => l.test(path)))
			.map(([path, input]) => `${path} (${input.bytesInOutput} bytes)`),
	);
}

/** @type {{ entry: string, paths: string[] }[]} */
const found = await Promise.all(
	ENTRIES.map(async (entry) => ({ entry, paths: await libraryBytes(entry) })),
);
const bad = found.filter(({ paths }) => paths.length > 0);
for (const { entry, paths } of bad) console.error(`${entry} bundles ${paths.join(", ")}`);
if (bad.length > 0) process.exit(1);
console.log(`No browser entry bundles Temporal or big.js (${ENTRIES.join(", ")}).`);
