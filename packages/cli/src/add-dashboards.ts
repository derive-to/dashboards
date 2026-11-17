import type { CodeDashboard, IntrospectingConnection, Model } from "@derive-to/dashboards-core";
import { deriveDashboards } from "derive-dashboards";
import { type CliConfig, readConnection } from "./config";
import { writeNew } from "./init";
import type { Io } from "./io";
import { cardinalityOf, renderStarters, starters } from "./starters/index";
import { broadestViewer, tenantsOf } from "./verify/index";

/**
 * Runs every tile of the starters once, as the busiest tenant (or as no tenant in an app of one),
 * and names each one that does not answer: a starter that fails here would fail in the app.
 */
async function tryTiles(
	model: Model,
	connection: IntrospectingConnection,
	list: readonly CodeDashboard[],
	io: Io,
): Promise<number> {
	const [tenant] = model.tenant === undefined ? [undefined] : await tenantsOf(model, connection);
	const ids = [...new Set(Object.values(model.sources).map((s) => s.in))];
	const dash = deriveDashboards({
		model,
		secret: `${crypto.randomUUID()}${crypto.randomUUID()}`,
		dashboards: list,
		viewer: () => null,
		access: { can: () => true },
		connections: Object.fromEntries(ids.map((id) => [id, connection])),
	});
	const viewer = { ...broadestViewer(model), ...(tenant === undefined ? {} : { tenant }) };
	const tiles = list.flatMap((board) =>
		Object.keys(board.document.widgets).map((widgetId) => ({ key: board.key, widgetId })),
	);
	const problems = await Promise.all(
		tiles.map(async ({ key, widgetId }) => {
			try {
				await dash.api.tile({ viewer, body: { dashboardId: `default:${key}`, widgetId } });
				return null;
			} catch (error) {
				return `  ${key}.${widgetId}: ${error instanceof Error ? error.message : String(error)}`;
			}
		}),
	);
	const failed = problems.filter((p) => p !== null);
	for (const p of failed) io.err(p);
	return failed.length;
}

/**
 * `add dashboards`: up to three starter dashboards from the config's model, written as code,
 * each tile run once against the database before the file is written.
 */
export async function addDashboards(
	config: CliConfig,
	flags: { out?: string; force?: boolean },
	io: Io,
): Promise<number> {
	const model = config.model;
	if (model === undefined)
		throw new Error(
			"The config has no model. Run `derive-dashboards init` first, then add it to the config.",
		);
	const connection = readConnection(config);
	const cardinality =
		connection === undefined ? new Map<string, number>() : await cardinalityOf(model, connection);
	const list = starters(model, cardinality);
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
