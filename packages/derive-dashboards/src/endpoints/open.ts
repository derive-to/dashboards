import {
	type ApiError,
	type AskEndpoint,
	CONTEXT_HEADER,
	createDashEndpoint,
	type DashboardResponse,
	type DashEndpoint,
	type OpenRequest,
	type TilesRequest,
	tilesToOpen,
} from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import type { Runtime } from "../execute";
import { HttpError } from "../http";
import { type BesideLine, openLines } from "../opening";
import { told } from "../refusal";
import type { CancellableLines } from "../tiles";
import { viewDashboard } from "./access";

/** The endpoints an opening is made of. */
type Parts = {
	dashboard: DashEndpoint<string, { dashboardId: string }, DashboardResponse>;
	tiles: DashEndpoint<string, unknown, CancellableLines<unknown>>;
	/** Those a board may read beside its dashboard: each that says how (`beside`). */
	beside: readonly DashEndpoint[];
};

/** The tiles to read with a dashboard: those named, or its tab's; none of one with nothing published. */
function wantedOf(rt: Runtime, body: OpenRequest, dashboard: DashboardResponse) {
	if (dashboard.unpublished === true) return { tiles: [], after: [] };
	if (body.tab !== undefined)
		return tilesToOpen(rt.kinds, dashboard.shown ?? dashboard.document, body.tab);
	return { tiles: body.tiles ?? [], after: body.after ?? [] };
}

/** Tiles whose request was refused whole (a host's hook, say): each says so, and the rest opens. */
async function* refusedTiles(count: number, error: ApiError): CancellableLines<never> {
	for (let i = 0; i < count; i++) yield { i, ok: false, error };
	yield { done: true };
}

/** The endpoints named, or the refusal of one that is not read beside a dashboard. */
function besideOf(parts: Parts, paths: readonly string[] = []) {
	return [...new Set(paths)].map((path) => {
		const endpoint = parts.beside.find((each) => each.path === path);
		if (endpoint !== undefined) return endpoint;
		const known = parts.beside.map((each) => each.path).join(", ");
		throw new HttpError(
			400,
			"BODY_INVALID",
			`beside: "${path}" is not read with a dashboard. Those that are: ${known}.`,
		);
	});
}

/**
 * Opens a dashboard in one request: its document, then its tiles and what its board reads beside
 * it, each as it comes. It is made of the endpoints themselves, answered in one call: the viewer,
 * the context, each grant and the document are asked for once, and every part is allowed or
 * refused exactly as its own endpoint would be, whatever becomes of the others.
 */
export function openEndpoint(rt: Runtime, parts: Parts) {
	/** One part beside the dashboard: its answer, or why it was refused, as its own endpoint says. */
	const besideLine = async (
		endpoint: DashEndpoint,
		at: { dashboardId: string; request: Request; ask: AskEndpoint },
	): Promise<BesideLine> => {
		const beside = endpoint.path;
		try {
			return {
				beside,
				ok: true,
				result: await at.ask(endpoint, endpoint.beside?.(at.dashboardId)),
			};
		} catch (error) {
			const { code, message } = told(rt.options, error, at.request);
			return { beside, ok: false, error: { code, message } };
		}
	};
	/** The tiles' own stream, started by their own endpoint; none where no tile is asked for. */
	const tileLines = async (
		body: TilesRequest,
		{ request, ask }: { request: Request; ask: AskEndpoint },
	): Promise<CancellableLines<unknown> | undefined> => {
		const count = body.tiles.length + (body.after?.length ?? 0);
		if (count === 0) return undefined;
		try {
			return await ask(parts.tiles, body);
		} catch (error) {
			const { code, message } = told(rt.options, error, request);
			return refusedTiles(count, { code, message });
		}
	};
	return createDashEndpoint("/dashboards/open", {
		method: "POST",
		access: viewDashboard,
		respond: "ndjson",
		parse: (input): OpenRequest => parseWith(bodies.open, input),
		handler: async ({ body, request, ask }) => {
			const { dashboardId, picks = {} } = body;
			const others = besideOf(parts, body.beside);
			const dashboard = await ask(parts.dashboard, { dashboardId });
			const { tiles, after } = wantedOf(rt, body, dashboard);
			const { version } = dashboard;
			const reads = await tileLines(
				{ dashboardId, version, picks, tiles, after },
				{ request, ask },
			);
			const opened = {
				context: request.headers.get(CONTEXT_HEADER),
				picks,
				tiles: [...tiles, ...after],
				beside: others.map((endpoint) => endpoint.path),
				dashboard,
			};
			const beside = others.map((endpoint) => besideLine(endpoint, { dashboardId, request, ask }));
			return openLines({ opened }, beside, reads);
		},
	});
}
