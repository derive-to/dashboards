import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Io } from "./io";

/** The packages the prebuilt bar imports, at ranges it is tested with; the shadcn path installs its own. */
const BAR_PEERS = [
	"radix-ui@^1.4.3",
	"cmdk@^1.1.1",
	"react-day-picker@^10.0.2",
	"lucide-react@>=0.562.0",
	"cn@^0.5.2",
	"class-variance-authority@^0.7.1",
];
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

/** The host's package manager, from its lockfile. */
function packageManager(cwd: string): { name: string; add: string[] } {
	if (existsSync(join(cwd, "pnpm-lock.yaml"))) return { name: "pnpm", add: ["add"] };
	if (existsSync(join(cwd, "yarn.lock"))) return { name: "yarn", add: ["add"] };
	if (existsSync(join(cwd, "bun.lock")) || existsSync(join(cwd, "bun.lockb")))
		return { name: "bun", add: ["add"] };
	return { name: "npm", add: ["install"] };
}

/** The registry item inside this package: dist/cli/add.mjs → dist/registry/filter-bar.json. */
const registryItem = () => fileURLToPath(new URL("../registry/filter-bar.json", import.meta.url));

const PREBUILT = `import "derive-dashboards/react/theme.css";
import "derive-dashboards/filter-bar/filter-bar.css";
import { FilterBar } from "derive-dashboards/filter-bar";

<DashboardsProvider client={client} components={{ FilterBar }}>`;

const SHADCN_LINE = `import { DashboardFilterBar } from "@/components/filter-bar";

<DashboardsProvider client={client} components={{ FilterBar: DashboardFilterBar }}>`;

/**
 * \`derive-dashboards add filter-bar\`: the Linear-style filter bar in whatever app this runs in.
 * With shadcn (a components.json), it adds the shadcn item so the bar is your code, styled by
 * your tokens. Without, it installs the prebuilt bar's packages. Either way it prints the one
 * provider change left to make. \`--dry-run\` prints the commands instead of running them.
 */
export function add(io: Io, item: string | undefined, dryRun: boolean, overwrite = false): number {
	if (item !== "filter-bar") {
		io.err(`add knows one item: filter-bar.${item === undefined ? "" : ` Not "${item}".`}`);
		return 2;
	}
	const problem = notAnApp(io.cwd);
	if (problem !== undefined) {
		io.err(problem);
		return 2;
	}
	const shadcn = existsSync(join(io.cwd, "components.json"));
	const pm = packageManager(io.cwd);
	const [command, args] = shadcn
		? ["npx", [SHADCN, "add", registryItem(), ...(overwrite ? ["--overwrite", "--yes"] : [])]]
		: [pm.name, [...pm.add, ...BAR_PEERS]];
	io.out(
		shadcn
			? "Found components.json: adding the shadcn filter bar to your components."
			: `No shadcn here: installing the prebuilt filter bar's packages into ${join(io.cwd, "package.json")} with ${pm.name}.`,
	);
	if (dryRun) io.out(`${command} ${args.join(" ")}`);
	else {
		const result = spawnSync(command, args, { cwd: io.cwd, stdio: "inherit", shell: false });
		if (result.status !== 0) {
			io.err(`${command} failed${result.error ? `: ${result.error.message}` : ""}.`);
			return 1;
		}
	}
	if (shadcn && !overwrite && existsSync(join(io.cwd, "components/filter-bar.tsx")))
		io.out(
			"components/filter-bar.tsx was already there and shadcn keeps it unless you say yes. To update it to this version, commit, run again with --overwrite, and use git diff to put back your own changes.",
		);
	io.out(
		`\nLast step, where you render dashboards (a client component in Next.js):\n\n${shadcn ? SHADCN_LINE : PREBUILT}\n\nMore: https://github.com/derive-to/dashboards/blob/main/docs/filters.md`,
	);
	return 0;
}
