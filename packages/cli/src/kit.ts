import { addCommand } from "./add";
import { addDashboards } from "./add-dashboards";
import type { CliConfig } from "./config";
import type { Io } from "./io";
import { scanCommand } from "./scan";
import { verify } from "./verify/index";

type KitFlags = {
	args?: string[];
	cwd?: string;
	"dry-run"?: boolean;
	overwrite?: boolean;
	out?: string;
	force?: boolean;
	json?: boolean;
	sources?: string;
};

/** The commands that add dashboards to an app: scan it, add to it, and verify it. */
export const KIT_COMMANDS: Record<
	string,
	(config: CliConfig, flags: KitFlags, io: Io) => Promise<number>
> = {
	scan: (config, flags, io) => scanCommand(config, flags, io),
	verify: (config, _flags, io) => verify(config, io),
	add: (config, flags, io) =>
		flags.args?.[0] === "dashboards"
			? addDashboards(config, flags, io)
			: Promise.resolve(addCommand(flags, io)),
};
