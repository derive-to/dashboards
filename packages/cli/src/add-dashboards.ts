import type { CodeDashboard, Model } from "@derive-to/dashboards-core";
import { type CliConfig, readConnection } from "./config";
import { writeNew } from "./init";
import type { Io } from "./io";
import { cardinalityOf, renderStarters, starters, startersFor } from "./starters/index";
import { countOf, sourceOf } from "./starters/model";
import { tryTiles } from "./tiles";

/** The sources `--sources` names, each checked against the model and its count measure. */
function namedSources(model: Model, sources: string | undefined): string[] | undefined {
	if (sources === undefined) return undefined;
	const names = sources
		.split(",")
		.map((n) => n.trim())
		.filter((n) => n !== "");
	const unknown = names.filter((n) => model.sources[n] === undefined);
	if (unknown.length > 0)
		throw new Error(
			`--sources names ${unknown.join(", ")}, which the model does not have. Its sources: ${Object.keys(model.sources).join(", ")}.`,
		);
	const uncounted = names.filter((n) => countOf(sourceOf(model, n)) === undefined);
	if (uncounted.length > 0)
		throw new Error(
			`${uncounted.join(", ")} has no plain count measure for a starter to count with.`,
		);
	return names;
}

/**
 * `add dashboards`: up to three starter dashboards from the config's model, written as code,
 * each tile run once against the database before the file is written.
 */
export async function addDashboards(
	config: CliConfig,
	flags: { out?: string; force?: boolean; sources?: string },
	io: Io,
): Promise<number> {
	const model = config.model;
	if (model === undefined)
		throw new Error(
			"The config has no model. Run `derive-dashboards init` first, then add it to the config.",
		);
	const names = startersFor(model, namedSources(model, flags.sources));
	const connection = readConnection(config);
	const cardinality =
		connection === undefined
			? new Map<string, number>()
			: await cardinalityOf(model, connection, names);
	const list = starters(model, cardinality, names);
	if (list.length === 0) {
		io.err("No source has a count measure to build a starter on.");
		return 1;
	}
	const failed = connection === undefined ? 0 : await tryTiles(model, connection, list, io);
	if (failed > 0) {
		io.err(`${String(failed)} tiles did not answer, so nothing is written.`);
		return 1;
	}
	await writeNew(
		io,
		flags.out ?? "dashboards.starters.ts",
		renderStarters(list),
		flags.force === true,
	);
	written(list, connection !== undefined, io);
	return 0;
}

/** What was written: each starter's id, title and size, and whether its tiles were run. */
function written(list: readonly CodeDashboard[], ran: boolean, io: Io) {
	for (const board of list)
		io.out(
			`  default:${board.key}  ${board.document.meta.title}: ${String(Object.keys(board.document.widgets).length)} widgets`,
		);
	io.out(
		ran
			? "Every tile answered once against the database."
			: "No connection in the config, so breakdowns by text fields are left out and no tile was run.",
	);
}
