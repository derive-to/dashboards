/* oxlint-disable no-await-in-loop -- one viewer's requests, each made after the answer to the one before */
import {
	type Doc,
	exploreFrom,
	type MetaResponse,
	metaReads,
	type Picks,
	type StoredQuery,
	toWire,
} from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { DASHBOARD, serverWith, type World } from "./reader-world";

/**
 * The Explore law: a tile explored (`exploreFrom`, its fields read by the viewer's `/meta`, as
 * the client does) is the same numbers the viewer was looking at. Wherever nothing was left
 * behind, `/query/run` on the explored chart (sent as the builder's preview sends it) answers the rows `/dashboards/tile` answers for the
 * tile under the same picks, on Postgres (PGlite), for a viewer who may read everything.
 *
 * Every case of a small world: the dashboard's own filter for tasks (none, or one of two), each
 * task tile, and the viewer's picks on the dashboard's filters (on the tile's source, or on a
 * source the tile does not read, which is left behind), each picked or not.
 */

const TASK_TILES = ["byPriority", "byStatus", "owners", "byOwner", "byTeam"] as const;

const BY_SOURCE = [
	{},
	{ task: { id: "own", member: "task.status", op: "notEquals", values: ["open"] } },
	{ task: { id: "own", member: "task.priority", op: "equals", values: ["high"] } },
];

/** Each filter's choices: not picked, or one of its picks. */
const CHOICES: Record<string, readonly (Picks[string] | undefined)[]> = {
	priority: [undefined, { op: "equals", values: ["low"] }, { op: "equals", values: ["high"] }],
	statusListed: [undefined, { op: "equals", values: ["open"] }],
	team: [undefined, { op: "equals", values: ["core"] }],
	region: [undefined, { op: "equals", values: ["EU"] }],
};

/** Every set of picks the choices make. */
const ALL_PICKS: Picks[] = Object.entries(CHOICES).reduce<Picks[]>(
	(sets, [id, choices]) =>
		sets.flatMap((set) =>
			choices.map((pick) => (pick === undefined ? set : { ...set, [id]: pick })),
		),
	[{}],
);

/** A query as the builder's preview sends it to `/query/run`. */
const wireOf = (query: StoredQuery | undefined) =>
	query === undefined ? undefined : toWire(query).wire;

/** Rows in one order, whichever order an answer gives them in. */
const sorted = (rows: unknown[][] | undefined) =>
	(rows ?? []).map((row) => JSON.stringify(row)).toSorted();

/** The world's dashboard as the server has it. */
async function documentOf(world: World): Promise<Doc> {
	const reply = await world.dash.handler(
		new Request(`http://app.test/api/dashboards/dashboards/get`, {
			method: "POST",
			headers: { "x-viewer": "finance" },
			body: JSON.stringify({ dashboardId: DASHBOARD }),
		}),
	);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the endpoint's answer, its document read as the core type
	return ((await reply.json()) as { document: Doc }).document;
}

/** The viewer's meta, as the client reads it to know what a tile can carry. */
async function metaOf(world: World): Promise<MetaResponse> {
	const reply = await world.dash.handler(
		new Request("http://app.test/api/dashboards/meta", { headers: { "x-viewer": "finance" } }),
	);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the endpoint's answer, read as the core type
	return (await reply.json()) as MetaResponse;
}

/** One case: left behind, or the tile's rows and the explored chart's, each with its status. */
type Outcome = { left: true } | { left: false; at: string; tile: Answered; run: Answered };
type Answered = { status: number; rows: string[]; error?: string | undefined };

/** A tile under some picks, explored and read both ways. */
async function outcomeOf(
	world: World,
	explored: ReturnType<typeof exploreFrom>,
	at: { widgetId: string; picks: Picks },
): Promise<Outcome> {
	if (explored.left.length > 0) return { left: true };
	const tile = await world.call("/dashboards/tile", "finance", { dashboardId: DASHBOARD, ...at });
	const run = await world.call("/query/run", "finance", {
		query: wireOf(explored.widget.queries["main"]),
	});
	return {
		left: false,
		at: JSON.stringify(at),
		tile: { status: tile.status, rows: sorted(tile.body.rows) },
		run: { status: run.status, rows: sorted(run.body.rows), error: run.body.error?.message },
	};
}

/** Every case of the world, under one filter of the dashboard's own. */
async function outcomesUnder(bySource: Record<string, unknown>): Promise<Outcome[]> {
	const world = serverWith({ bySource });
	const doc = await documentOf(world);
	const reads = metaReads(await metaOf(world));
	const outcomes: Outcome[] = [];
	for (const widgetId of TASK_TILES)
		for (const picks of ALL_PICKS)
			outcomes.push(
				await outcomeOf(world, exploreFrom(doc, widgetId, { picks }, reads), { widgetId, picks }),
			);
	return outcomes;
}

/** The cases whose two answers differ, or that were refused, named by where they are. */
const differing = (outcomes: readonly Outcome[]) =>
	outcomes.flatMap((o) =>
		o.left ||
		(o.tile.status === 200 && o.run.status === 200 && o.run.rows.join() === o.tile.rows.join())
			? []
			: [o],
	);

/** The cases that were compared: nothing left behind. */
const comparedOf = (outcomes: readonly Outcome[]) => outcomes.flatMap((o) => (o.left ? [] : [o]));

describe("law: Explore on a tile reads the numbers the tile showed", () => {
	it("answers the tile's rows wherever nothing was left behind", async () => {
		const outcomes: Outcome[] = [];
		for (const bySource of BY_SOURCE) outcomes.push(...(await outcomesUnder(bySource)));
		expect(differing(outcomes)).toEqual([]);
		// Not vacuous: many cases are compared, most of them read rows, and some leave a pick behind.
		const compared = comparedOf(outcomes);
		expect(compared.length).toBeGreaterThan(50);
		expect(compared.filter((o) => o.tile.rows.length > 0).length).toBeGreaterThan(40);
		expect(outcomes.length - compared.length).toBeGreaterThan(50);
	}, 120_000);
});
