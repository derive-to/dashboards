import type {
	Command,
	CoreContract,
	Doc,
	OpenLine,
	StoredQuery,
	TileLine,
	TileRequest,
	Widget,
} from "@derive-to/dashboards-core";
import { MAX_TILES_PER_REQUEST } from "@derive-to/dashboards-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countsOf, type OpeningCost, openingFaults } from "./opening-faults";
import type { StatementLog } from "./statement-log";

/** Sends one request to the server under test, signed in, and counts it. */
type Send = (path: string, body?: unknown) => Promise<Response>;

/** A running server for `openingSuite`: the app's own route, with rows in its database. */
export type OpeningHost = {
	/** Where the API answers: "https://app.test/api/dashboards". */
	url: string;
	/** The app's own route, so what it does around the library is heard too. */
	handler: (request: Request) => Response | Promise<Response>;
	/** What signs a request in, as somebody who may read every query below and make a dashboard. */
	headers?: Readonly<Record<string, string>>;
	/**
	 * A chart's query for each source worth opening: a measure by a dimension, with rows to show.
	 * With no dimension every tile shows the same chart, and the snapshot says `charts: 1`.
	 */
	queries: readonly [StoredQuery, ...StoredQuery[]];
	/** Hears every statement the server sends its database (`statementLog`). */
	log: StatementLog;
	/** Saves a dashboard and gives its id. Left out, it is made and published through the API. */
	save?: (document: Doc) => Promise<string>;
	/**
	 * Opens a dashboard as the app's page does, where that is not the library's own way: every
	 * request goes through `send`, and it gives each tile's line. Left out, `/dashboards/open`.
	 */
	open?: (dashboardId: string, send: Send) => Promise<readonly TileLine[]>;
	close?: () => Promise<void> | void;
};

const FIRST = 6;
const MANY = 30;

const boardOf = (queries: readonly StoredQuery[]): Doc => ({
	specVersion: 1,
	meta: { title: `Opening suite, ${String(queries.length)} tiles` },
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: queries.map((_query, i) => ({ widget: `w${String(i)}`, x: 0, y: i, w: 6, h: 1 })),
		},
	],
	widgets: Object.fromEntries(
		queries.map((query, i): [string, Widget] => [
			`w${String(i)}`,
			{ kind: "table", title: `Tile ${String(i)}`, queries: { main: query } },
		]),
	),
	controls: [],
	scope: { bySource: {} },
});

/**
 * `count` queries of one source, no two the same: each asks for one row more. A query with no
 * dimension has one row whatever it asks for, so its tiles all show the same chart.
 */
export const distinct = (query: StoredQuery, count: number): StoredQuery[] =>
	Array.from({ length: count }, (_, i) =>
		(query.dimensions ?? []).length === 0 ? query : { ...query, limit: i + 1 },
	);

async function linesOf(response: Response): Promise<OpenLine[]> {
	const text = await response.text();
	if (!response.ok) throw new Error(`${String(response.status)}: ${text.slice(0, 500)}`);
	return text
		.split("\n")
		.filter((line) => line !== "")
		.map((line): OpenLine => JSON.parse(line));
}

/** The endpoints a dashboard is made and published through. */
type Making = "/dashboards/new" | "/dashboards/draft/apply" | "/dashboards/draft/publish";

/** Makes a dashboard and publishes it, as a person does. */
async function publish(send: Send, document: Doc): Promise<string> {
	const post = async <P extends Making>(
		path: P,
		body: CoreContract[P]["body"],
	): Promise<CoreContract[P]["answer"]> => {
		const response = await send(path, body);
		if (response.ok) return response.json();
		throw new Error(
			`The suite could not save its dashboard (${path}): ${await response.text()} Give \`save\` where nobody may make one through the API.`,
		);
	};
	const made = await post("/dashboards/new", { title: document.meta.title });
	const { dashboardId } = made;
	const tab = made.doc.tabs[0]?.id ?? "main";
	const adds = document.tabs.flatMap(({ layout }) =>
		layout.flatMap(({ widget: id, ...at }): Command[] => {
			const widget = document.widgets[id];
			return widget === undefined
				? []
				: [{ commandId: `add-${id}`, type: "widget.add", tab, id, widget, at }];
		}),
	);
	const first: Command[] =
		made.doc.tabs.length > 0 ? [] : [{ commandId: "tab", type: "tab.add", id: tab, title: "Main" }];
	const { draft } = await post("/dashboards/draft/apply", {
		dashboardId,
		expectedRevision: made.revision,
		commands: [...first, ...adds],
	});
	await post("/dashboards/draft/publish", {
		dashboardId,
		expectedRevision: draft.revision,
		requestId: `opening-suite-${dashboardId}`,
		head: 0,
	});
	return dashboardId;
}

/** Why a tile has nothing to draw, if it has not. */
const unansweredOf = (line: TileLine): string[] => {
	if (!("i" in line)) return [];
	if (!line.ok) return [`Tile ${String(line.i)} was refused: ${line.error.message}`];
	return line.result.rows.length > 0
		? []
		: [`Tile ${String(line.i)} has no rows: give the suite a query that has some.`];
};

/** Saves dashboards on `host`, opens them, and says what each opening cost. */
export function openingCosts(host: OpeningHost) {
	const statements: OpeningCost["statements"][number][] = [];
	const send: Send = async (path, body) => {
		const { origin } = new URL(host.url);
		const response = await host.handler(
			new Request(`${host.url}${path}`, {
				method: "POST",
				headers: { "content-type": "application/json", origin, ...host.headers },
				body: JSON.stringify(body ?? {}),
			}),
		);
		// A stream still reads: its statements are all heard once it ends.
		const whole = new Response(await response.text(), response);
		statements.push(host.log.take());
		return whole;
	};
	const save = host.save ?? ((document: Doc) => publish(send, document));
	const tab = { first: FIRST, after: MAX_TILES_PER_REQUEST - FIRST };
	const open =
		host.open ??
		(async (dashboardId: string) =>
			(await linesOf(await send("/dashboards/open", { dashboardId, tab }))).filter(
				(line) => "i" in line,
			));
	const costOf = async (count: number, ask: () => Promise<readonly TileLine[]>) => {
		host.log.take();
		statements.length = 0;
		const lines = await ask();
		const answered = lines.filter((line) => "i" in line).length;
		return {
			tiles: count,
			requests: statements.length,
			unanswered: [
				...(answered === count ? [] : [`${String(answered)} of ${String(count)} tiles answered.`]),
				...lines.flatMap((line) => unansweredOf(line)),
			],
			statements: [...statements],
		};
	};
	return async (queries: readonly StoredQuery[]) => {
		const dashboardId = await save(boardOf(queries));
		const tiles = queries.map((_query, i): TileRequest => ({ widgetId: `w${String(i)}` }));
		return {
			opened: await costOf(tiles.length, () => open(dashboardId, send)),
			/** Its tiles alone, as a filter or a refresh asks for them. */
			again: await costOf(tiles.length, async () => {
				const parts = { tiles: tiles.slice(0, FIRST), after: tiles.slice(FIRST) };
				const lines = await linesOf(await send("/dashboards/tiles", { dashboardId, ...parts }));
				return lines.filter((line) => "i" in line);
			}),
		};
	};
}

/**
 * Holds a server to one rule: opening a dashboard of thirty tiles asks what opening one tile
 * asks, and reads each chart's data once. It makes dashboards of `queries`, opens them through
 * the app's own route, and hears every statement the database is sent. The counts are kept in a
 * snapshot beside the test, so one more question shows in the change that brings it.
 *
 * ```ts
 * openingSuite("our dashboards", async () => ({ url, handler, headers, queries, log }));
 * ```
 */
export function openingSuite(name: string, start: () => Promise<OpeningHost>): void {
	describe(`opening a dashboard: ${name}`, { timeout: 60_000 }, () => {
		let host: OpeningHost;
		let measure: ReturnType<typeof openingCosts>;
		beforeAll(async () => {
			host = await start();
			measure = openingCosts(host);
		}, 60_000);
		afterAll(() => host.close?.());

		it("asks of thirty tiles what it asks of one, and reads each chart once", async () => {
			const one = await measure(distinct(host.queries[0], 1));
			const ten = await measure(distinct(host.queries[0], 10));
			const many = await measure(distinct(host.queries[0], MANY));
			expect(openingFaults(one.opened, ten.opened)).toEqual([]);
			expect(openingFaults(one.opened, many.opened)).toEqual([]);
			expect(openingFaults(one.again, many.again)).toEqual([]);
			expect({ opened: countsOf(many.opened), again: countsOf(many.again) }).toMatchSnapshot();
		});

		it("reads a chart that every tile shows once", async () => {
			const one = await measure([host.queries[0]]);
			const many = await measure(Array.from({ length: MANY }, () => host.queries[0]));
			expect(openingFaults(one.opened, many.opened)).toEqual([]);
			expect(countsOf(many.opened)).toEqual(countsOf(one.opened));
		});

		it("asks of every source together what it asks of one tile of each", async () => {
			const few = await measure(host.queries);
			const each = Math.floor(MANY / host.queries.length);
			const many = await measure(host.queries.flatMap((query) => distinct(query, each)));
			expect(openingFaults(few.opened, many.opened)).toEqual([]);
			expect(countsOf(few.opened)).toMatchSnapshot();
		});
	});
}
