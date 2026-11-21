import { describe, expect, it } from "vitest";
import { HttpError } from "../src/index";
import { dash } from "./fixture";

/**
 * Law: one refusal, one answer, whichever way the endpoint is reached. For every endpoint the
 * library serves, every viewer and every body of a small world of wrong ones, the HTTP handler
 * and `api.<name>` agree: the handler answers a status of 400 or more exactly when the call
 * throws, and then the call throws an `HttpError` with the handler's status and code. The world
 * reaches each kind of refusal: no viewer, a body the schema refuses, an unknown dashboard, an
 * unknown widget, query or control (the engine's TILE_UNKNOWN and PICK_INVALID), a member or
 * source the model lacks, and a missing store.
 */
const BODIES: readonly unknown[] = [
	{},
	{ dashboardId: 7 },
	{ dashboardId: "default:nope", widgetId: "x" },
	{ dashboardId: "default:tasks", widgetId: "nope" },
	{ dashboardId: "default:tasks", widgetId: "byStatus", query: "nope" },
	{ dashboardId: "default:tasks", widgetId: "byStatus", picks: { nope: "x" } },
	{
		dashboardId: "default:tasks",
		widgetId: "byStatus",
		picks: { status: { op: "gt", values: [] } },
	},
	{ dashboardId: "default:tasks", tiles: [{ widgetId: "nope" }] },
	{ query: { kind: "aggregate", source: "task", measures: [{ id: "m1", measure: "task.nope" }] } },
	{ query: { kind: "aggregate", source: "nope", measures: [{ id: "m1", measure: "nope.count" }] } },
	{ source: "nope", member: "task.nope" },
	{ dashboardId: "default:tasks", generation: 1, revision: 1, commands: [] },
];

const VIEWERS = [null, "member", "admin"] as const;

const headersOf = (viewer: string | null) => (viewer === null ? {} : { "x-viewer": viewer });

/** What the handler answered: its status and code when it refused, "answered" otherwise. */
async function overHttp(
	route: { path: string; method: string },
	viewer: string | null,
	body: unknown,
) {
	const response = await dash.handler(
		new Request(`http://app.test/api/dashboards${route.path}`, {
			method: route.method,
			headers: headersOf(viewer),
			...(route.method === "GET" ? {} : { body: JSON.stringify(body) }),
		}),
	);
	const text = await response.text();
	if (response.status < 400) return "answered";
	const { error } = JSON.parse(text) as { error: { code: string } };
	return `${response.status} ${error.code}`;
}

/** What the server-side call did: "answered" (a stream read to its end), or what it threw. */
async function overApi(call: unknown, viewer: string | null, body: unknown): Promise<string> {
	if (typeof call !== "function") return "not a call";
	try {
		const output: unknown = await Reflect.apply(call, undefined, [
			{ body, headers: headersOf(viewer) },
		]);
		if (typeof output === "object" && output !== null && Symbol.asyncIterator in output)
			for await (const _ of output as AsyncIterable<unknown>);
		return "answered";
	} catch (error) {
		return error instanceof HttpError ? `${error.status} ${error.code}` : `threw ${String(error)}`;
	}
}

/** The library's endpoints by name, each with its route: `api` lists them in the routes' order. */
function endpoints() {
	const api: Record<string, unknown> = dash.api;
	const names = Object.keys(api).filter((name) => name !== "cache");
	return names.flatMap((name, i) => {
		const route = dash.routes[i];
		return route === undefined ? [] : [{ name, call: api[name], route }];
	});
}

/** Every endpoint as every viewer with every body. */
const CASES = endpoints().flatMap((endpoint) =>
	VIEWERS.flatMap((viewer) => BODIES.map((body) => ({ ...endpoint, viewer, body }))),
);

/** Every case where the two ways disagree, named. */
async function disagreements(): Promise<string[]> {
	const found: string[] = [];
	for (const { name, call, route, viewer, body } of CASES) {
		// Each case is one request; they run in order so a failure reads in order.
		// oxlint-disable-next-line eslint/no-await-in-loop
		const [http, api] = await Promise.all([
			overHttp(route, viewer, body),
			overApi(call, viewer, body),
		]);
		const where = `api.${name} as ${viewer ?? "nobody"} with ${JSON.stringify(body)}`;
		if (http !== api) found.push(`${where}: HTTP ${http}, api ${api}`);
	}
	return found;
}

describe("every api call refuses as the handler does", () => {
	it("throws HttpError with the handler's status and code, for every endpoint, viewer and body", async () => {
		expect(endpoints()).toHaveLength(dash.routes.length);
		expect(await disagreements()).toEqual([]);
		// Every endpoint by three viewers and twelve bodies, both ways in: seconds, not the default 5.
	}, 60_000);
});
