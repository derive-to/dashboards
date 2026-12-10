// The browser entries bring neither the calendar library (Temporal) nor the decimal library
// (big.js): core reads text time and exact text without them (`time/text-time.ts`,
// `exact/text.ts`, `exact/stored.ts`), so a page that only draws answers loads neither. A
// library counts when it puts bytes in the bundle, not when it is merely parsed: esbuild parses
// every module a barrel names and drops what nothing uses. The parts only an editor or a drill
// opens load later: a read-only dashboard's first load holds none of them. Nor does it hold the
// engine local answers run (`derive-dashboards/core/local`), which a host turns on with `local`
// and which loads after the first paint, when a tab's slices are read. The Vue entry loads
// no React with the page: React, its DOM and the dashboards' components wait for the first
// dashboard to be shown.
//
//   node scripts/check-browser-libs.mjs    (after pnpm build and node scripts/assemble.mjs)

import { build } from "esbuild";

// Each bundle is of the built package, as a host's is: `tsconfigRaw` keeps the sample's
// tsconfig, which maps some entries to their source for type checks, out of it.
const PEERS = ["react", "react-dom", "react/jsx-runtime", "recharts"];
/** Loaded only where a host turns local answers on, after the first paint (`local-tiles.ts`). */
const LATER_ENTRIES = ["derive-dashboards/core/local"];
const ENTRIES = [
	"derive-dashboards/react",
	"derive-dashboards/charts-react",
	"derive-dashboards/charts",
	"derive-dashboards/page",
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
		external: [...PEERS, ...LATER_ENTRIES],
		tsconfigRaw: {},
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

// The built package's modules are `.mjs`.
const LATER = /[\\/](?:WidgetBuilder|EditBar|ReviewPanel|History|DrillPanel)\.mjs$/u;
const split = await build({
	stdin: { contents: 'export * from "derive-dashboards/react";', resolveDir: "examples/acme" },
	bundle: true,
	splitting: true,
	write: false,
	format: "esm",
	platform: "browser",
	external: PEERS,
	tsconfigRaw: {},
	logLevel: "silent",
	metafile: true,
	outdir: "out",
});
const outputs = split.metafile.outputs;
// The entry and the chunks it imports statically load with the page; dynamic imports wait.
const first = new Set(["out/stdin.js"]);
for (const key of first)
	for (const i of outputs[key]?.imports ?? [])
		if (i.kind === "import-statement" && i.path in outputs) first.add(i.path);
const early = [...first].flatMap((key) =>
	Object.keys(outputs[key]?.inputs ?? {}).filter((path) => LATER.test(path)),
);
for (const path of early) console.error(`derive-dashboards/react loads ${path} on first load`);
// The parts are in the bundle at all: a check that finds none of them would pass by looking nowhere.
const lazy = Object.values(outputs).flatMap((o) =>
	Object.keys(o.inputs).filter((p) => LATER.test(p)),
);
if (lazy.length === 0) {
	console.error("derive-dashboards/react bundles none of the parts that should load later.");
	process.exit(1);
}

// The Vue entry as a Vue app bundles it: Vue is the app's own, and React is counted. A module
// that draws with React imports it, so with no React in the page's first load there is no
// component in it either; the charts are named apart, since the kit under them is plain.
const REACT = /node_modules[\\/](?:react|react-dom|scheduler|swr)[\\/]|[\\/]dist[\\/]charts/u;
const vue = await build({
	stdin: { contents: 'export * from "derive-dashboards/vue";', resolveDir: "examples/acme" },
	bundle: true,
	splitting: true,
	write: false,
	format: "esm",
	platform: "browser",
	external: ["vue"],
	tsconfigRaw: {},
	define: { "process.env.NODE_ENV": '"production"' },
	logLevel: "silent",
	metafile: true,
	outdir: "out",
});
const vueOutputs = vue.metafile.outputs;
const withPage = new Set(["out/stdin.js"]);
for (const key of withPage)
	for (const i of vueOutputs[key]?.imports ?? [])
		if (i.kind === "import-statement" && i.path in vueOutputs) withPage.add(i.path);
const reactEarly = [...withPage].flatMap((key) =>
	Object.entries(vueOutputs[key]?.inputs ?? {}).flatMap(([path, input]) =>
		input.bytesInOutput > 0 && REACT.test(path) ? [path] : [],
	),
);
for (const path of reactEarly) console.error(`derive-dashboards/vue loads ${path} with the page`);
if (bad.length > 0 || early.length > 0 || reactEarly.length > 0) process.exit(1);
console.log(
	`No browser entry bundles Temporal or big.js (${ENTRIES.join(", ")}); editing and drill parts load later; derive-dashboards/vue loads no React with the page.`,
);
