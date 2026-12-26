import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Resource, Verb, Viewer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { allows, allowsSensitive, asksOnEveryRead } from "../src/grant";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * One rule of access: only `true` grants. Whatever else the host's `can` answers ("yes", 1, an
 * object, a promise of one), every endpoint refuses, the same way. The rule lives in one function
 * (`allows`), every question the library asks of `access` goes through it, and every endpoint
 * holds to it.
 */

const ANSWERS: unknown[] = [true, "yes", "true", 1, {}, [], false, 0, null, undefined, Number.NaN];
const viewer: Viewer = { id: "u1", roles: [] };
const resource: Resource = { kind: "tenant" };

/** Every answer a host's `can` might give, at once and as a promise, and whether it grants. */
const CASES = ANSWERS.flatMap((answer) =>
	[false, true].map((later) => ({ answer, later, grants: answer === true })),
);

/**
 * The host's `can`, answering one value: typed `boolean`, as the option is, though a JavaScript
 * host may answer anything, which is what the law is about.
 */
const answering =
	(answer: unknown, later: boolean) =>
	(_v: Viewer, _verb: Verb, _r: Resource): boolean | Promise<boolean> =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a host's answer of any type, as JavaScript allows
		(later ? Promise.resolve(answer) : answer) as boolean;

/** A question put to `access` directly: `access.can`, or `can` taken out of an access. */
const ASKS_ACCESS =
	/access\s*\.\s*(?:can|sensitive|everyRead)\b|\{[^}]*\b(?:can|sensitive|everyRead)\b[^}]*\}\s*=\s*[\w.]*access\b/u;

/** The source files, other than grant.ts, that ask `access` themselves. */
function readersOfAccess(): string[] {
	const root = new URL("../src/", import.meta.url).pathname;
	return readdirSync(root, { recursive: true, encoding: "utf8" })
		.filter((f) => f.endsWith(".ts") && f !== "grant.ts")
		.filter((f) => ASKS_ACCESS.test(readFileSync(join(root, f), "utf8")));
}

describe("the rule", () => {
	it.each(CASES)("grants on $answer (later: $later) exactly when it is true", async (c) => {
		const can = answering(c.answer, c.later);
		const sensitive = answering(c.answer, false);
		expect(await allows({ can }, viewer, "view", resource)).toBe(c.grants);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above: sensitive answers at once
		expect(allowsSensitive({ can, sensitive: sensitive as () => boolean }, viewer, "x.y")).toBe(
			c.grants,
		);
	});

	it("is the only reader of access: no other file asks `can`, `sensitive` or `everyRead` itself", () => {
		expect(readersOfAccess()).toEqual([]);
	});

	it.each(ANSWERS)("asks on every read only when `everyRead` is true itself: %s", (given) => {
		const can = answering(true, false);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a host's value of any type, as JavaScript allows
		expect(asksOnEveryRead({ can, everyRead: given as boolean })).toBe(given === true);
	});
});

const D = "default:tasks";
const query = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
};
const view = { by: "items" };
const dashboardDrill = {
	origin: { kind: "dashboard", dashboardId: D, widgetId: "byStatus", picks: {} },
	execution: "x",
	path: [],
	view,
};
const queryDrill = { origin: { kind: "query", query }, execution: "x", path: [], view };

/** A body for every endpoint that asks `can`, and for the two that list what it allows. */
const REFUSED: Record<string, unknown> = {
	"/dashboards/get": { dashboardId: D },
	"/dashboards/tile": { dashboardId: D, widgetId: "byStatus" },
	"/dashboards/tiles": { dashboardId: D, tiles: [{ widgetId: "byStatus" }] },
	"/dashboards/open": { dashboardId: D, tiles: [{ widgetId: "byStatus" }] },
	"/dashboards/records": { dashboardId: D, widgetId: "byStatus" },
	"/dashboards/slices": { dashboardId: D, widgets: ["byStatus"] },
	"/dashboards/drill": { state: dashboardDrill },
	"/dashboards/control-values": { dashboardId: D, controlId: "status" },
	"/dashboards/new": { title: "New" },
	"/dashboards/draft/start": { dashboardId: D },
	"/dashboards/draft/apply": {
		dashboardId: D,
		expectedRevision: 0,
		commands: [{ commandId: "c", type: "meta.set", title: "T" }],
	},
	"/dashboards/draft/undo": { dashboardId: D, expectedRevision: 0 },
	"/dashboards/draft/steps": { dashboardId: D },
	"/dashboards/draft/preview": { dashboardId: D },
	"/dashboards/draft/rebase": { dashboardId: D, expectedRevision: 0, head: 0 },
	"/dashboards/draft/publish": { dashboardId: D, expectedRevision: 0, requestId: "r", head: 0 },
	"/dashboards/draft/discard": { dashboardId: D, expectedRevision: 0 },
	"/dashboards/versions": { dashboardId: D },
	"/dashboards/version": { dashboardId: D, version: 1 },
	"/dashboards/restore": { dashboardId: D, version: 1, requestId: "r" },
	"/dashboards/archive": { dashboardId: D },
	"/query/run": { query },
	"/query/batch": { queries: [query] },
	"/query/records": { query },
	"/query/drill": { state: queryDrill },
	"/meta/values": { member: "task.status" },
};

/** How many a list holds; -1 when it is not one. */
const countOf = (list: unknown) => (Array.isArray(list) ? list.length : -1);

/** Endpoints that list what `can` allows, and leave out what it does not, rather than refusing. */
const LISTED: Record<string, (body: object) => number> = {
	"/dashboards/list": (b) => countOf(Reflect.get(b, "dashboards")),
	"/meta": (b) => countOf(Reflect.get(b, "sources")),
};

/** Endpoints that ask nothing of `can` and read no rows: what bodies the server takes, and whether a query's names resolve. */
const ASKS_NOTHING = ["/meta/schemas", "/query/validate"];

const serverAnswering = (answer: unknown, later: boolean) =>
	deriveDashboards({ ...fixtureOptions().options, access: { can: answering(answer, later) } });

/** Whether an answer refused: the request, or, for a stream (a batch), its item. */
const forbidden = (r: Awaited<ReturnType<typeof call>>) =>
	(r.status === 403 && r.body.error?.code === "FORBIDDEN") ||
	r.body.results?.[0]?.error?.code === "FORBIDDEN";

/** The endpoints whose answer does not follow the rule for this `can`: a path, and what it answered. */
async function brokenFor(c: (typeof CASES)[number]): Promise<string[]> {
	const { handler } = serverAnswering(c.answer, c.later);
	const asked = await Promise.all(
		Object.entries(REFUSED).map(async ([path, body]) => {
			const r = await call(path, "admin", body, { handler });
			return forbidden(r) === c.grants ? [`${path}: ${JSON.stringify(r.body)}`] : [];
		}),
	);
	const listed = await Promise.all(
		Object.entries(LISTED).map(async ([path, count]) => {
			const r = await call(path, "admin", undefined, { handler });
			return count(r.body) > 0 === c.grants ? [] : [`${path}: ${JSON.stringify(r.body)}`];
		}),
	);
	return [...asked, ...listed].flat();
}

describe("every endpoint", () => {
	it("is covered here: each asks `can`, lists by it, or asks nothing", () => {
		const paths = serverAnswering(true, false).routes.map((r) => r.path);
		expect(paths.toSorted()).toEqual(
			[...Object.keys(REFUSED), ...Object.keys(LISTED), ...ASKS_NOTHING].toSorted(),
		);
	});

	it.each(CASES)(
		"grants exactly when `can` answers true, and refuses $answer (later: $later) the same way",
		async (c) => {
			expect(await brokenFor(c)).toEqual([]);
		},
	);
});
