/* oxlint-disable no-await-in-loop -- one person's requests, each made after the answer to the one before */
import { beforeAll, describe, expect, it } from "vitest";
import { type Answer, DASHBOARD, serverWith, type World } from "./reader-world";

/**
 * The drill law: a drill reads a field as a free question would, and shows what it says it can.
 *
 * 1. **A drill never reads a field for a reader the host refuses what that field reads.** A
 *    field reads itself, its source when that is not the source its tile reads from, the name
 *    it is shown as (and that name's source), and, where the host asks on every read, what a
 *    `ref` reads through its join. So a Breakdown by a field, a comparison by it, a step on it
 *    (a link somebody else drew) and a column of it answer exactly when a free question
 *    grouped by that field would (`READS`, held against `/query/run` itself).
 * 2. **What a drill offers and promises is what it then answers.** Every field it offers
 *    answers; rows it says open do open, and rows it says do not are refused as a view it
 *    cannot show, never as forbidden; a tile's own answer says of its rows what the drill will.
 *
 * Checked for each source and member a host can refuse one reader, one at a time, with and
 * without `access.everyRead`, from a dashboard's tiles (rows, and two counts of different
 * values) and from a free question, on a source whose rows are ordered by its time or by a
 * `ref`.
 */

type Who = "staff" | "finance";

/**
 * What reading each field takes of the host, as `kind:id`: always, and where it asks on every
 * read. A field through a join is its own source's, by that source's id; a field shown as
 * another reads the name; a `ref` is asked about by its own id, and as what it reads only
 * where the host asks on every read.
 */
const READS: Record<string, { reads: readonly string[]; everyRead?: readonly string[] }> = {
	"task.priority": { reads: ["member:task.priority"] },
	"task.status": { reads: ["member:task.status"] },
	"task.kind": { reads: ["member:task.kind"] },
	"task.createdAt": { reads: ["member:task.createdAt"] },
	"task.owner.name": { reads: ["source:person", "member:person.name"] },
	"task.owner.team": { reads: ["source:person", "member:person.team"] },
	"task.ownerId": { reads: ["member:task.ownerId", "source:person", "member:person.name"] },
	"task.ownerTeam": {
		reads: ["member:task.ownerTeam"],
		everyRead: ["source:person", "member:person.team"],
	},
};

/** What a host refuses its staff, one thing at a time; `person.id` is read by nothing they need. */
const REFUSALS = [
	undefined,
	"source:person",
	"member:person.name",
	"member:person.team",
	"member:person.id",
	"member:task.ownerId",
	"member:task.ownerTeam",
	"member:task.status",
	"member:task.kind",
	"member:task.createdAt",
] as const;

const PREFER = ["ownerTeam", "owner.name", "owner.team", "ownerId"];
const COLUMNS = ["priority", "ownerTeam", "ownerId", "kind"];
/** A task's rows, ordered by the source's own time, or by a `ref` to the owner's team. */
const SHAPES = {
	"its time": { prefer: PREFER, records: { columns: COLUMNS } },
	"a ref": { prefer: PREFER, records: { columns: COLUMNS, order: [["ownerTeam", "asc"]] } },
} as const;
type Ordered = keyof typeof SHAPES;

type Case = { refuse: string | undefined; everyRead: boolean; orderedBy: Ordered };
const CASES: Case[] = [false, true].flatMap((everyRead) => [
	...REFUSALS.map((refuse) => ({ refuse, everyRead, orderedBy: "its time" as const })),
	// Ordered by a `ref`: what the order reads through its join is the reader's to be allowed.
	...([undefined, "source:person", "member:person.team"] as const).map((refuse) => ({
		refuse,
		everyRead,
		orderedBy: "a ref" as const,
	})),
]);

/** Whether the host of a case allows its staff everything a field reads. */
function mayRead(at: Case, field: string): boolean {
	const found = READS[field];
	if (found === undefined) throw new Error(`The law does not say what "${field}" reads.`);
	const asked = [...found.reads, ...(at.everyRead ? (found.everyRead ?? []) : [])];
	return at.refuse === undefined || !asked.includes(at.refuse);
}

const COUNT = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
};

/** Where a drill starts: a tile of the world's dashboard, or a free question. */
type Origin = {
	name: string;
	widgetId?: string;
	/** The field a count of different values lists them by; none for a line that lists rows. */
	listedBy?: string;
};
const ORIGINS: readonly Origin[] = [
	{ name: "a tile of rows", widgetId: "byPriority" },
	{ name: "a count of different statuses", widgetId: "statuses", listedBy: "task.status" },
	{ name: "a count of different owners", widgetId: "owners", listedBy: "task.ownerId" },
	{ name: "a free question" },
];
/** The answer a drill starts from, as one person draws it. */
async function drawn(world: World, origin: Origin, who: Who): Promise<Answer> {
	const { widgetId } = origin;
	const reply =
		widgetId === undefined
			? await world.call("/query/run", who, { query: COUNT })
			: await world.call("/dashboards/tile", who, { dashboardId: DASHBOARD, widgetId });
	return reply.body;
}

/** A drill of an answer, by a view, on a path. */
function drill(
	world: World,
	who: Who,
	at: { origin: Origin; execution: string | undefined; view: object; path?: string[] },
) {
	const { widgetId } = at.origin;
	const origin =
		widgetId === undefined
			? { kind: "query", query: COUNT }
			: { kind: "dashboard", dashboardId: DASHBOARD, widgetId, picks: {} };
	return world.call(widgetId === undefined ? "/query/drill" : "/dashboards/drill", who, {
		state: {
			origin,
			entry: "m1",
			execution: at.execution ?? "",
			path: at.path ?? [],
			view: at.view,
		},
	});
}

/** The view a drill picks for itself: a Breakdown that names no field. */
const FIRST = { by: "breakdown" };

type Reply = Awaited<ReturnType<World["call"]>>;

/**
 * What a reader the host refuses nothing is offered from each origin, and a link they drew to
 * the first group of each offered field: the same for every case of one host and one order, so
 * drawn once.
 */
type Open = Map<string, { execution: string | undefined; steps: Map<string, string> }>;
const OPEN = new Map<string, Promise<Open>>();
function openFor(at: Case): Promise<Open> {
	const key = `${String(at.everyRead)}:${at.orderedBy}`;
	const known = OPEN.get(key) ?? drawOpen(at);
	OPEN.set(key, known);
	return known;
}
async function drawOpen(at: Case): Promise<Open> {
	const world = serverWith({ everyRead: at.everyRead, shape: SHAPES[at.orderedBy] });
	const open: Open = new Map();
	for (const origin of ORIGINS) {
		const { execution } = (await drawn(world, origin, "finance")).drill ?? {};
		const first = await drill(world, "finance", { origin, execution, view: FIRST });
		const steps = new Map<string, string>();
		for (const { id } of first.body.summary?.offered ?? []) {
			const view = { by: "breakdown", member: id };
			const groups = await drill(world, "finance", { origin, execution, view });
			steps.set(id, `${groups.body.view?.drill?.answer ?? ""}#0`);
		}
		open.set(origin.name, { execution, steps });
	}
	return open;
}

/** Everything one origin answered the refused reader in one case. */
type Seen = {
	origin: Origin;
	/** The fields a reader refused nothing is offered here. */
	fields: string[];
	tile: Answer;
	first: Reply;
	items: Reply;
	trend: Reply;
	breakdown: Map<string, Reply>;
	comparison: Map<string, Reply>;
	/** A link somebody else drew, a step on each field. */
	step: Map<string, Reply>;
};

async function seenFrom(world: World, origin: Origin, open: Open): Promise<Seen> {
	const from = open.get(origin.name);
	const fields = [...(from?.steps.keys() ?? [])];
	const tile = await drawn(world, origin, "staff");
	const mine = { origin, execution: tile.drill?.execution };
	const by = async (view: (field: string) => object, more: object = {}) => {
		const replies = new Map<string, Reply>();
		for (const field of fields)
			replies.set(field, await drill(world, "staff", { ...mine, ...more, view: view(field) }));
		return replies;
	};
	const step = new Map<string, Reply>();
	for (const [field, row] of from?.steps ?? [])
		step.set(
			field,
			await drill(world, "staff", {
				origin,
				execution: from?.execution,
				path: [row],
				view: FIRST,
			}),
		);
	return {
		origin,
		fields,
		tile,
		first: await drill(world, "staff", { ...mine, view: FIRST }),
		items: await drill(world, "staff", { ...mine, view: { by: "items" } }),
		trend: await drill(world, "staff", { ...mine, view: { by: "trend" } }),
		breakdown: await by((member) => ({ by: "breakdown", member })),
		comparison: await by((member) => ({ by: "comparison", member })),
		step,
	};
}

/** Whether a view answered, or was refused as one the drill cannot show: never as forbidden. */
const shown = (reply: Reply | undefined): boolean | string => {
	if (reply?.status === 200) return true;
	return reply?.body.error?.code === "DRILL_UNSUPPORTED"
		? false
		: `${String(reply?.status)} ${String(reply?.body.error?.message)}`;
};

/** The fields a task's rows are ordered by in a case. */
function orderOf(at: Case): string[] {
	const shape = SHAPES[at.orderedBy];
	return "order" in shape.records
		? shape.records.order.map(([name]) => `task.${name}`)
		: ["task.createdAt"];
}

/**
 * Whether an origin's rows open for the refused reader: where the host asks on every read, the
 * fields the rows are ordered by; and, always, the field a count of different values lists
 * them by, which a drill adds to what its tile showed.
 */
function rowsOpen(at: Case, origin: Origin): boolean {
	const ordered = !at.everyRead || orderOf(at).every((field) => mayRead(at, field));
	return ordered && (origin.listedBy === undefined || mayRead(at, origin.listedBy));
}

/** The fields that read another source: through the join, shown as a name of it, a `ref` to it. */
const THROUGH_A_JOIN = ["task.ownerTeam", "task.owner.name", "task.owner.team", "task.ownerId"];

/** Something said of each origin, by its name: what the law expects, or what was seen. */
const byOrigin = <T>(seen: readonly Seen[], of: (s: Seen) => T): Record<string, T> =>
	Object.fromEntries(seen.map((s) => [s.origin.name, of(s)]));

/** Something said of each field an origin offers a reader refused nothing. */
const byField = <T>(s: Seen, of: (field: string) => T): Record<string, T> =>
	Object.fromEntries(s.fields.map((field) => [field, of(field)]));

/** Whether a free question grouped by each field the law names answers the refused reader. */
async function freeAnswers(world: World): Promise<Record<string, boolean>> {
	const answered: Record<string, boolean> = {};
	for (const field of Object.keys(READS)) {
		// A time field is read by a question that filters by it; any other, by one grouped by it.
		const query =
			field === "task.createdAt"
				? { ...COUNT, filters: { member: field, op: "set", values: [] } }
				: { ...COUNT, dimensions: [{ id: "d1", member: field }] };
		answered[field] = (await world.call("/query/run", "staff", { query })).status === 200;
	}
	return answered;
}

/** What a drill said of its rows and of its line over time, and what asking for each then gave. */
const promised = (s: Seen) => ({
	rows: { says: s.first.body.summary?.can.items.ok, gives: shown(s.items) },
	overTime: { says: s.first.body.summary?.can.trend.ok, gives: shown(s.trend) },
});

/** Whether a tile's own answer says its rows do not open. */
const withoutRows = (s: Seen) => s.tile.drill?.withoutItems?.includes("m1") === true;

/**
 * What a tile's own answer may say of its rows: where the host asks on every read, exactly
 * whether they open; where it does not, the tile asks the host nothing of a field, so it says
 * "no rows" only of rows the drill does not open either.
 */
const mayOmitRows = (at: Case, s: Seen): boolean[] =>
	at.everyRead ? [!rowsOpen(at, s.origin)] : [false, !rowsOpen(at, s.origin)];

const RECORD_FIELDS = COLUMNS.map((name) => `task.${name}`);

/** The origins whose lines list rows, where those rows open for the refused reader. */
const withRows = (at: Case, seen: readonly Seen[]) =>
	seen.filter((s) => s.origin.listedBy === undefined && rowsOpen(at, s.origin));

/** The record fields a drill's rows list as columns, in the model's order; none where the rows do not open. */
function listedColumns(s: Seen): string[] {
	const listed = s.items.body.view?.columns?.map((column) => column.member) ?? [];
	return RECORD_FIELDS.filter((field) => listed.includes(field));
}

/** Whether a link somebody else drew kept its step on a field, for the refused reader. */
function keptStep(s: Seen, field: string): boolean | string {
	const reply = s.step.get(field);
	return reply?.status === 200 ? reply.body.path?.length === 1 : shown(reply);
}

describe.each(CASES)(
	"a reader refused $refuse, everyRead $everyRead, rows ordered by $orderedBy",
	(at) => {
		let world: World;
		let seen: Seen[];
		beforeAll(async () => {
			world = serverWith({
				everyRead: at.everyRead,
				shape: SHAPES[at.orderedBy],
				...(at.refuse === undefined ? {} : { refuse: [at.refuse] }),
			});
			const open = await openFor(at);
			seen = [];
			for (const origin of ORIGINS) seen.push(await seenFrom(world, origin, open));
		}, 120_000);

		it("is asked by a free question grouped by each field what the law says the field reads", async () => {
			expect(await freeAnswers(world)).toEqual(
				Object.fromEntries(Object.keys(READS).map((field) => [field, mayRead(at, field)])),
			);
		});

		it("draws each answer a drill starts from, and is offered fields where nothing is refused", () => {
			// Not vacuous: every origin answers this reader, and the fields a host can refuse are offered.
			expect(seen.filter((s) => s.tile.error !== undefined)).toEqual([]);
			expect(byOrigin(seen, (s) => THROUGH_A_JOIN.filter((f) => s.fields.includes(f)))).toEqual(
				byOrigin(seen, () => THROUGH_A_JOIN),
			);
		});

		it("breaks a drill down, and compares it, by a field exactly where the reader may read all the field reads", () => {
			const expected = byOrigin(seen, (s) => byField(s, (field) => mayRead(at, field)));
			expect(byOrigin(seen, (s) => byField(s, (f) => shown(s.breakdown.get(f))))).toEqual(expected);
			expect(byOrigin(seen, (s) => byField(s, (f) => shown(s.comparison.get(f))))).toEqual(
				expected,
			);
		});

		it("is offered exactly the fields the reader may read, and opens on a view it can show", () => {
			expect(byOrigin(seen, (s) => s.first.status)).toEqual(byOrigin(seen, () => 200));
			expect(
				byOrigin(seen, (s) => s.first.body.summary?.offered?.map((field) => field.id)),
			).toEqual(byOrigin(seen, (s) => s.fields.filter((field) => mayRead(at, field))));
		});

		it("says whether its rows open, and over time, as they then do: never a refusal after a promise", () => {
			const timed = mayRead(at, "task.createdAt");
			expect(byOrigin(seen, (s) => promised(s))).toEqual(
				byOrigin(seen, (s) => ({
					rows: { says: rowsOpen(at, s.origin), gives: rowsOpen(at, s.origin) },
					overTime: { says: timed, gives: timed },
				})),
			);
		});

		it("is told by the tile's own answer that its rows do not open, where the host asks on every read", () => {
			// Never "no rows" for rows the drill opens; and with `everyRead`, never rows it then refuses.
			expect(byOrigin(seen, (s) => mayOmitRows(at, s).includes(withoutRows(s)))).toEqual(
				byOrigin(seen, () => true),
			);
		});

		it("lists as columns of its rows exactly the fields the reader may read", () => {
			const rows = withRows(at, seen);
			expect(byOrigin(rows, (s) => listedColumns(s))).toEqual(
				byOrigin(rows, () => RECORD_FIELDS.filter((field) => mayRead(at, field))),
			);
		});

		it("opens a link somebody else drew without a step on a field the reader may not read", () => {
			expect(byOrigin(seen, (s) => byField(s, (field) => keptStep(s, field)))).toEqual(
				byOrigin(seen, (s) => byField(s, (field) => mayRead(at, field))),
			);
		});
	},
);
