import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Io } from "./io";

/** The packages the prebuilt bar imports; the shadcn path installs its own. */
const BAR_PEERS = [
	"radix-ui",
	"cmdk",
	"react-day-picker",
	"lucide-react",
	"cn",
	"class-variance-authority",
];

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

const SHADCN = `import { DashboardFilterBar } from "@/components/filter-bar";

<DashboardsProvider client={client} components={{ FilterBar: DashboardFilterBar }}>`;

/**
 * \`derive-dashboards add filter-bar\`: the Linear-style filter bar in whatever app this runs in.
 * With shadcn (a components.json), it adds the shadcn item so the bar is your code, styled by
 * your tokens. Without, it installs the prebuilt bar's packages. Either way it prints the one
 * provider change left to make. \`--dry-run\` prints the commands instead of running them.
 */
export function add(io: Io, item: string | undefined, dryRun: boolean): number {
	if (item !== "filter-bar") {
		io.err(`add knows one item: filter-bar.${item === undefined ? "" : ` Not "${item}".`}`);
		return 2;
	}
	const shadcn = existsSync(join(io.cwd, "components.json"));
	const pm = packageManager(io.cwd);
	const [command, args] = shadcn
		? ["npx", ["shadcn@latest", "add", registryItem()]]
		: [pm.name, [...pm.add, ...BAR_PEERS]];
	io.out(
		shadcn
			? "Found components.json: adding the shadcn filter bar to your components."
			: `No shadcn here: installing the prebuilt filter bar's packages with ${pm.name}.`,
	);
	if (dryRun) io.out(`${command} ${args.join(" ")}`);
	else {
		const result = spawnSync(command, args, { cwd: io.cwd, stdio: "inherit", shell: false });
		if (result.status !== 0) {
			io.err(`${command} failed${result.error ? `: ${result.error.message}` : ""}.`);
			return 1;
		}
	}
	io.out(`\nLast step, where you render dashboards:\n\n${shadcn ? SHADCN : PREBUILT}\n`);
	return 0;
}
