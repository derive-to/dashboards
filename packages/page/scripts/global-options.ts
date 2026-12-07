import { readFile } from "node:fs/promises";
import { type BuildOptions, type Plugin, transform } from "esbuild";

/**
 * What the dashboards load only when asked (the widget editor, the drill panel, the history,
 * the tabs' editor) a page never opens: it has no drill and no edit. A bundler that splits
 * would leave each in a file of its own; one file cannot, so each is left out, and asking for
 * one fails as a load that failed does.
 */
// esbuild's filters are Go regular expressions, which take no flags.
// oxlint-disable-next-line eslint/require-unicode-regexp -- Go's syntax has no flags
const EVERY = /.*/;
// oxlint-disable-next-line eslint/require-unicode-regexp -- Go's syntax has no flags
const SHEET = /\.css$/;

const nothingLater: Plugin = {
	name: "nothing-later",
	setup(build) {
		build.onResolve({ filter: EVERY }, (args) =>
			args.kind === "dynamic-import" ? { path: args.path, namespace: "never-opened" } : undefined,
		);
		build.onLoad({ filter: EVERY, namespace: "never-opened" }, () => ({
			contents: 'throw new Error("A data page opens no panel and no editor.");',
			loader: "js",
		}));
	},
};

/** Each stylesheet as minified text, for the bundle to add to its page. */
const minifiedSheets: Plugin = {
	name: "minified-sheets",
	setup(build) {
		build.onLoad({ filter: SHEET }, async (args) => {
			const css = await readFile(args.path, "utf8");
			const { code } = await transform(css, { loader: "css", minify: true });
			return { contents: code, loader: "text" };
		});
	},
};

/**
 * How the page script is built: one self-contained file (React, the tiles, the chart renderers
 * and the styles as text), minified, from the workspace's source. The build and the size
 * budget read the same options, so the budget weighs what ships.
 */
export const GLOBAL_OPTIONS = {
	entryPoints: [new URL("../src/global.ts", import.meta.url).pathname],
	bundle: true,
	format: "iife",
	platform: "browser",
	target: "es2022",
	minify: true,
	legalComments: "none",
	conditions: ["dev-source"],
	plugins: [nothingLater, minifiedSheets],
	define: { "process.env.NODE_ENV": '"production"' },
	logLevel: "warning",
} satisfies BuildOptions;
