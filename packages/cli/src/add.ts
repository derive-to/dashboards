import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Io } from "./io";

/** The shadcn CLI version the registry item is tested with. */
const SHADCN = "shadcn@4.23.0";

type Manifest = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

/** The React version installed in the app, when it is: what will run, not what the range allows. */
function installedReact(cwd: string): string | undefined {
	try {
		const manifest = JSON.parse(
			readFileSync(join(cwd, "node_modules/react/package.json"), "utf8"),
		) as { version?: string };
		return manifest.version;
	} catch {
		return undefined;
	}
}

/**
 * Why this folder is not an app to add the bar to, or undefined when it is: it needs its own
 * package.json (so no package manager walks up into a parent project), React 19, and the library.
 */
function notAnApp(cwd: string): string | undefined {
	const file = join(cwd, "package.json");
	if (!existsSync(file))
		return `There is no package.json in ${cwd}. Run this in your React app's folder (where its package.json is), or pass --cwd <folder>.`;
	let manifest: Manifest;
	try {
		manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;
	} catch {
		return `${file} is not valid JSON.`;
	}
	const deps = { ...manifest.devDependencies, ...manifest.dependencies };
	if (deps["derive-dashboards"] === undefined)
		return `${file} does not list derive-dashboards. Install it first: npm install derive-dashboards`;
	const react = installedReact(cwd) ?? deps["react"];
	if (react === undefined)
		return `${file} does not list react. The filter bar is a React component.`;
	const major = /(\d+)/u.exec(react)?.[1];
	if (major !== undefined && Number(major) < 19)
		return `The filter bar needs React 19; ${file} has react ${react}. Upgrade React, or keep the built-in bar.`;
	return undefined;
}

/** The registry item inside this package: dist/cli/add.mjs → dist/registry/filter-bar.json. */
const registryItem = () => fileURLToPath(new URL("../registry/filter-bar.json", import.meta.url));

const SHADCN_LINE = `import { DashboardFilterBar } from "@/components/filter-bar";

<DashboardsProvider client={client} components={{ FilterBar: DashboardFilterBar }}>`;

/** Runs (or, for a dry run, prints) the shadcn CLI on the packaged item; false when it failed. */
function runShadcn(io: Io, dryRun: boolean, overwrite: boolean): boolean {
	const args = [SHADCN, "add", registryItem(), ...(overwrite ? ["--overwrite", "--yes"] : [])];
	if (dryRun) {
		io.out(`npx ${args.join(" ")}`);
		return true;
	}
	const result = spawnSync("npx", args, { cwd: io.cwd, stdio: "inherit", shell: false });
	if (result.status === 0) return true;
	io.err(`npx shadcn failed${result.error ? `: ${result.error.message}` : ""}.`);
	return false;
}

/**
 * `derive-dashboards add filter-bar`: the Linear-style filter bar as your own code. Every
 * dashboard already draws it (the built-in bar); in a shadcn app this copies the shadcn version
 * into your components, styled by your tokens. Without shadcn there is nothing to add.
 * `--dry-run` prints the command instead of running it; `--overwrite` replaces a copy you have.
 */
function add(io: Io, item: string | undefined, dryRun: boolean, overwrite = false): number {
	if (item !== "filter-bar") {
		io.err(`add knows one item: filter-bar.${item === undefined ? "" : ` Not "${item}".`}`);
		return 2;
	}
	const problem = notAnApp(io.cwd);
	if (problem !== undefined) {
		io.err(problem);
		return 2;
	}
	if (!existsSync(join(io.cwd, "components.json"))) {
		io.out(
			"Every dashboard already has the filter bar: the built-in one, styled by derive-dashboards/react/theme.css and your own CSS (see docs/filters.md).\nTo own its code instead, set up shadcn/ui (npx shadcn@latest init) and run this again.",
		);
		return 0;
	}
	io.out("Found components.json: adding the shadcn filter bar to your components.");
	if (!runShadcn(io, dryRun, overwrite)) return 1;
	if (!overwrite && existsSync(join(io.cwd, "components/filter-bar.tsx")))
		io.out(
			"components/filter-bar.tsx was already there and shadcn keeps it unless you say yes. To update it to this version, commit, run again with --overwrite, and use git diff to put back your own changes.",
		);
	io.out(
		`\nLast step, where you render dashboards (a client component in Next.js):\n\n${SHADCN_LINE}\n\nMore: https://github.com/derive-to/dashboards/blob/main/docs/filters.md`,
	);
	return 0;
}

/** The CLI's `add` command: `--cwd` picks the app's folder, `--dry-run` and `--overwrite` pass on. */
export function addCommand(
	flags: { args?: string[]; cwd?: string; "dry-run"?: boolean; overwrite?: boolean },
	io: Io,
): number {
	const cwd = flags.cwd === undefined ? io.cwd : resolve(io.cwd, flags.cwd);
	return add({ ...io, cwd }, flags.args?.[0], flags["dry-run"] === true, flags.overwrite === true);
}
