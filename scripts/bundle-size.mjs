// What each browser entry adds to an app's bundle: minified and gzipped, with React, React DOM
// and Recharts left out (the app has them already) and everything else the entry pulls in counted.
// The Vue entry is measured with Vue left out and React counted: a Vue app has the one and
// brings the other only for the dashboards, when the first of them is shown.
//
//   node scripts/bundle-size.mjs    (after pnpm build and node scripts/assemble.mjs)

import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const PEERS = ["react", "react-dom", "react/jsx-runtime", "recharts"];

/** @param {number} bytes */
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;

/**
 * An entry bundled as an app would: what loads first, and what loads later (lazy panels).
 * @param {string} contents
 * @param {string[]} [external] what the app has already
 */
async function measure(contents, external = PEERS) {
	const result = await build({
		stdin: { contents, resolveDir: "examples/acme" },
		bundle: true,
		splitting: true,
		outdir: "out",
		minify: true,
		write: false,
		format: "esm",
		platform: "browser",
		external,
		// The sample's tsconfig maps `derive-dashboards/react` to its source for type checks; read
		// through it, an entry was counted from source and again from the built package beside it.
		tsconfigRaw: {},
		define: { "process.env.NODE_ENV": '"production"' },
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
// esbuild puts a module in the page's first load when the entry so much as names a file that
// re-exports it, so about 20 kB of core lands there that a Vite build (which docs/vue.md
// measures: about 5 kB with the page) leaves for when a dashboard is shown.
const vue = await measure('export * from "derive-dashboards/vue";', ["vue"]);
console.log(
	`derive-dashboards/vue (React and the charts counted, as esbuild splits it): ${kb(vue.first)} gzip with the page, ${kb(vue.later)} gzip when a dashboard is shown or a panel opened`,
);
