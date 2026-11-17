import type { CodeDashboard, IntrospectingConnection, Model } from "@derive-to/dashboards-core";
import { deriveDashboards } from "derive-dashboards";
import type { Io } from "./io";
import { broadestViewer, tenantsOf } from "./verify/index";

/**
 * Runs every tile of the starters once, as the busiest tenant (or as no tenant in an app of one),
 * and names each one that does not answer: a starter that fails here would fail in the app.
 */
export async function tryTiles(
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
