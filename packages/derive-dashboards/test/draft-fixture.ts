/** One store and one handler that the draft tests share, with readers for their answers. */
import type {
	DashboardListResponse,
	DashboardResponse,
	Draft,
	Preview,
	PublishResponse,
	Resource,
	VersionEntry,
	Viewer,
	Widget,
} from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { createTables, deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

const store = new PGlite();
export const adapter = pgliteAdapter(store);

/** Resolves once the store's tables exist; each test file awaits it in `beforeAll`. */
export const ready = createTables(adapter);

/** Admins (u1) manage; members (u2) only view; the narrow admin (u3) edits but cannot read status. */
export const { options } = fixtureOptions();
const dash = deriveDashboards({
	drill: true,
	...options,
	database: adapter,
	access: {
		can: (viewer: Viewer, verb: string, resource: Resource) => {
			if (viewer.id === "u2") return verb === "view";
			if (verb === "manage") return viewer.id === "u1";
			return !(viewer.id === "u3" && resource.kind === "member" && resource.id === "task.status");
		},
	},
});
/** Any of the answers these endpoints give, read field by field. */
type Body = Partial<
	Draft &
		DashboardResponse &
		PublishResponse & {
			draft: Draft;
			acknowledged: string[];
			rows: unknown;
			error: { code: string; message: string };
			dashboards: DashboardListResponse["dashboards"];
			can: DashboardResponse["can"] & DashboardListResponse["can"];
			versions: VersionEntry[];
			next: number;
			removed: boolean;
			hasDraft: true;
			unpublished: true;
			discarded: true;
			changes: Draft["changes"];
			undone: unknown[];
			head: number;
			since: Preview["since"];
			refused: Preview["refused"];
			overlaps: Preview["overlaps"];
			publishedBy: Preview["publishedBy"];
		}
>;
export const ask = async (path: string, viewer: string, body?: unknown) => {
	const response = await call(path, viewer, body, { handler: dash.handler });
	// Each test reads the fields of the response it expects.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return response as unknown as { status: number; body: Body };
};

export const widgetIds = (body: Body) => Object.keys(body.document?.widgets ?? {}).toSorted();
export const idOf = (body: Body) => body.dashboardId ?? "";

export const count: Widget = {
	kind: "number",
	title: "Tasks",
	queries: {
		main: { kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.count" }] },
	},
};
export const add = (commandId: string, id: string) => ({
	commandId,
	type: "widget.add",
	tab: "main",
	id,
	widget: count,
	at: { x: 0, y: 4, w: 3, h: 2 },
});

/** Makes a dashboard and publishes `widgets` versions of it, one widget more each time. */
export async function published(title: string, widgets: number) {
	const id = idOf((await ask("/dashboards/new", "admin", { title })).body);
	for (let n = 1; n <= widgets; n += 1) {
		// oxlint-disable-next-line no-await-in-loop -- each version builds on the one before
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		// oxlint-disable-next-line no-await-in-loop -- in order
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add(`${title}-${n}`, `w${n}`)],
		});
		// oxlint-disable-next-line no-await-in-loop -- in order
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: `${title}-p${n}`,
			head: n - 1,
		});
	}
	return id;
}

/** The shared handler, for tests that read a raw response. */
export const handler = (request: Request) => dash.handler(request);
