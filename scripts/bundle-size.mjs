// What each browser entry adds to an app's bundle: minified and gzipped, with React, React DOM
// and Recharts left out (the app has them already) and everything else the entry pulls in counted.
//
//   node scripts/bundle-size.mjs    (after pnpm build and node scripts/assemble.mjs)

import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const PEERS = ["react", "react-dom", "react/jsx-runtime", "recharts"];

/** @param {number} bytes */
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;

/** An entry bundled as an app would: what loads first, and what loads later (lazy panels). */
/** @param {string} contents */
async function measure(contents) {
	const result = await build({
		stdin: { contents, resolveDir: "examples/acme" },
		bundle: true,
		splitting: true,
		outdir: "out",
		minify: true,
		write: false,
		format: "esm",
		platform: "browser",
		external: PEERS,
		logLevel: "silent",
		metafile: true,
	});
	const outputs = result.metafile.outputs;
	/** @param {string} key */
	const gzipOf = (key) => {
		const file = result.outputFiles.find((f) => f.path.endsWith(key));
		return file === undefined ? 0 : gzipSync(file.contents).length;
	};
	// The entry and what it imports statically load with the page; dynamic imports wait.
	const first = new Set(["out/stdin.js"]);
	for (const key of first)
		for (const i of outputs[key]?.imports ?? [])
			if (i.kind === "import-statement" && i.path in outputs) first.add(i.path);
	const firstGzip = [...first].reduce((n, key) => n + gzipOf(key), 0);
	const all = Object.keys(outputs).reduce((n, key) => n + gzipOf(key), 0);
	return { first: firstGzip, later: all - firstGzip };
}

/** @type {[string, string][]} */
const rows = [
	["derive-dashboards/react", 'export * from "derive-dashboards/react";'],
	[
		"react + recharts",
		'export * from "derive-dashboards/react"; export * from "derive-dashboards/recharts";',
	],
	[
		"react + charts-react",
		'export * from "derive-dashboards/react"; export * from "derive-dashboards/charts-react";',
	],
];
const measured = await Promise.all(rows.map(([, contents]) => measure(contents)));
for (const [i, [name]] of rows.entries()) {
	const { first, later } = measured[i] ?? { first: 0, later: 0 };
	console.log(`${name}: ${kb(first)} gzip on first load, ${kb(later)} gzip loaded later`);
}
