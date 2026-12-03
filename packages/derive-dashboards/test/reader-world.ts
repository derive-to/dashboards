/**
 * A small world for the tests of who may read what (`reader-*.test.ts`, `listing.laws.test.ts`):
 * sales, tasks and the people who own them, in PGlite. Each test starts its own server over the
 * same tables, with the access it is about: which sources and members the host's `can` refuses,
 * whether it asks on every read, and who its `sensitive` allows. What the host was asked is
 * kept, so a test can read it back.
 *
 * Importing this module opens the database for the importing test file and closes it after.
 */
import type { DashOptions, Doc, Model, Resource, Verb, Viewer } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll } from "vitest";
import { createTables, deriveDashboards, postgresConnection } from "../src/index";
import { pgliteAdapter } from "./pglite-adapter";

const text = (column: string) => ({ kind: "string", column, collation: "binary" }) as const;
const time = (column: string) => ({ kind: "time", column, storage: "timestamptz" }) as const;
const cents = { scale: 2, stored: "minor_units" } as const;

/** What a test changes in the model: marks, and whether a sale's time is its sensitive field. */
type Shape = {
	/** Marks `task.createdAt` sensitive: the source's own time, which orders its rows by default. */
	sensitiveTime?: boolean;
	/** Marks `task.done`'s condition field, `task.status`, sensitive. */
	sensitiveStatus?: boolean;
	/** Leaves `task.status` out of the model, as a host that removed a field would. */
	withoutStatus?: boolean;
	/** Marks `task.kind` sensitive: a field no tile or filter of the dashboard reads. */
	sensitiveKind?: boolean;
	/** Hides `task.kind`: a field `/meta` and a drill never list. */
	hiddenKind?: boolean;
	/** Marks the count of people sensitive: the names table's own measure. */
	sensitiveHeadcount?: boolean;
	/**
	 * Gives a sale its buyer, shown as the region they bought in, and a tile grouped by it: a
	 * field named by another field of its own source, whose first measure is the sensitive total.
	 */
	buyerShown?: boolean;
	/** The fields a drill of a task offers first (`drill.prefer`), by name. */
	prefer?: readonly string[];
	/** What a task's rows show and are ordered by (`records`), by name. */
	records?: { columns: readonly string[]; order?: readonly (readonly [string, "asc" | "desc"])[] };
};

/** The measures of a task that read its status: a conditional count, a ratio of it, a count of the different ones. */
const statusMeasures = {
	done: {
		kind: "count",
		where: { member: "task.status", op: "equals", values: ["done"] },
		merge: "sum",
	},
	doneShare: { kind: "ratio", numerator: "done", denominator: "count", merge: "none" },
	statuses: { kind: "count", distinct: "status", merge: "none" },
} as const;

/** What a test says of a task's drill and rows, as the model writes it. */
const drilled = (shape: Shape) => ({
	...(shape.prefer === undefined ? {} : { drill: { prefer: shape.prefer } }),
	...(shape.records === undefined ? {} : { records: shape.records }),
});

/** The model: a sale has no plain count, a task names its owner through a join. */
function modelOf(shape: Shape = {}): Model {
	const status = {
		...text("status"),
		values: ["open", "done"],
		...(shape.sensitiveStatus === true ? { sensitive: true } : {}),
	};
	return {
		version: 1,
		sources: {
			/** No plain count: its measures are a sum over a sensitive column and a distinct count. */
			sale: {
				table: "sale",
				in: "main",
				key: ["id"],
				time: "soldAt",
				noun: { one: "sale", other: "sales" },
				measures: {
					total: { kind: "sum", of: "amount_cents", numeric: cents, merge: "sum" },
					buyers: { kind: "count", distinct: "customer_id", merge: "none" },
				},
				dimensions: {
					region: text("region"),
					channel: text("channel"),
					...(shape.buyerShown === true
						? { buyer: { ...text("customer_id"), shownAs: "region" } }
						: {}),
					amount: { kind: "number", column: "amount_cents", sensitive: true },
					soldAt: time("sold_at"),
				},
			},
			task: {
				table: "task",
				in: "main",
				key: ["id"],
				time: "createdAt",
				noun: { one: "task", other: "tasks" },
				joins: {
					owner: { to: "person", on: [["owner_id", "id"]], relationship: "many_to_one" },
				},
				...drilled(shape),
				measures: {
					count: { kind: "count", merge: "sum" },
					/** How many different owners: a count over the column `ownerId` shows by name. */
					owners: { kind: "count", distinct: "owner_id", merge: "none" },
					...(shape.withoutStatus === true ? {} : statusMeasures),
				},
				dimensions: {
					...(shape.withoutStatus === true ? {} : { status }),
					priority: { ...text("priority"), values: ["low", "high"] },
					/** Read by no tile and no filter of the world's dashboard. */
					kind: {
						...text("kind"),
						...(shape.sensitiveKind === true ? { sensitive: true } : {}),
						...(shape.hiddenKind === true ? { hidden: true } : {}),
					},
					/** The owner's id, shown as the owner's name. */
					ownerId: { ...text("owner_id"), shownAs: "owner.name" },
					/** The owner's team, read through the join. */
					ownerTeam: { kind: "ref", join: "owner", label: "team" },
					createdAt: {
						...time("created_at"),
						...(shape.sensitiveTime === true ? { sensitive: true } : {}),
					},
				},
			},
			person: {
				table: "person",
				in: "main",
				key: ["id"],
				measures: {
					count: {
						kind: "count",
						merge: "sum",
						...(shape.sensitiveHeadcount === true ? { sensitive: true } : {}),
					},
				},
				dimensions: { id: text("id"), name: text("name"), team: text("team") },
			},
		},
	};
}

const tile = (kind: string, title: string, query: object) => ({
	kind,
	title,
	queries: { main: { kind: "aggregate", ...query } },
});
const filter = (id: string, member: string, values: "lookup" | readonly string[] = "lookup") => ({
	id,
	label: id,
	kind: "filter",
	member,
	ops: ["equals"],
	values,
	multi: false,
});

/** A dashboard over the world; a test may add its own filter for a source (`scope.bySource`). */
function documentOf(shape: Shape = {}, bySource: Record<string, unknown> = {}): Doc {
	const tasks = [{ id: "n", measure: "task.count" }];
	const byStatus = tile("bar", "Tasks by status", {
		source: "task",
		measures: tasks,
		dimensions: [{ id: "s", member: "task.status" }],
	});
	const onStatus = {
		doneShare: tile("number", "Share done", {
			source: "task",
			measures: [{ id: "r", measure: "task.doneShare" }],
		}),
		statuses: tile("number", "Different statuses", {
			source: "task",
			measures: [{ id: "d", measure: "task.statuses" }],
		}),
	};
	const widgets = {
		byPriority: tile("bar", "Tasks by priority", {
			source: "task",
			measures: tasks,
			dimensions: [{ id: "p", member: "task.priority" }],
		}),
		...(shape.withoutStatus === true ? {} : { byStatus, ...onStatus }),
		owners: tile("number", "Different owners", {
			source: "task",
			measures: [{ id: "o", measure: "task.owners" }],
		}),
		byOwner: tile("table", "Tasks by owner", {
			source: "task",
			measures: tasks,
			dimensions: [{ id: "o", member: "task.ownerId" }],
		}),
		byTeam: tile("table", "Tasks by the owner's team", {
			source: "task",
			measures: tasks,
			dimensions: [{ id: "t", member: "task.ownerTeam" }],
		}),
		buyers: tile("table", "Buyers by region", {
			source: "sale",
			measures: [{ id: "b", measure: "sale.buyers" }],
			dimensions: [{ id: "g", member: "sale.region" }],
		}),
		...(shape.buyerShown === true
			? {
					byBuyer: tile("table", "Sales by buyer", {
						source: "sale",
						measures: [{ id: "b", measure: "sale.buyers" }],
						dimensions: [{ id: "c", member: "sale.buyer" }],
					}),
				}
			: {}),
	};
	const controls = [
		filter("region", "sale.region"),
		filter("channel", "sale.channel"),
		filter("priority", "task.priority"),
		filter("team", "person.team"),
		// Its values written down by whoever made the dashboard, not read from the rows.
		...(shape.withoutStatus === true ? [] : [filter("statusListed", "task.status", ["open"])]),
	];
	const layout = Object.keys(widgets).map((id, i) => ({ widget: id, x: 0, y: i * 4, w: 6, h: 4 }));
	// Built from the lists above; the server checks it as it starts, as it does any code dashboard.
	return {
		specVersion: 1,
		meta: { title: "Work" },
		tabs: [{ id: "main", title: "Main", layout }],
		widgets,
		controls,
		scope: { bySource },
	} as unknown as Doc;
}

export const DASHBOARD = "default:work";

const VIEWERS: Record<string, Viewer> = {
	/** Staff the host's rules are about. */
	staff: { id: "u-staff", roles: ["staff"] },
	/** Finance: allowed whatever a test's rules refuse staff. */
	finance: { id: "u-finance", roles: ["finance"] },
};

const db = new PGlite();
const store = pgliteAdapter(db);
beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await db.exec(`
		CREATE TABLE person (id text PRIMARY KEY, name text, team text);
		INSERT INTO person VALUES ('p1', 'Ada', 'core'), ('p2', 'Bo', 'growth');
		CREATE TABLE task (id text PRIMARY KEY, status text, priority text, kind text, owner_id text, created_at timestamptz);
		INSERT INTO task VALUES
			('t1', 'done', 'high', 'bug', 'p1', '2026-11-01T10:00:00Z'), ('t2', 'done', 'low', 'chore', 'p2', '2026-11-02T10:00:00Z'),
			('t3', 'open', 'low', 'bug', 'p2', '2026-11-03T10:00:00Z'), ('t4', 'open', 'high', 'bug', 'p1', '2026-11-04T10:00:00Z');
		CREATE TABLE sale (id text PRIMARY KEY, region text, channel text, amount_cents bigint, customer_id text, sold_at timestamptz);
		INSERT INTO sale VALUES
			('s1', 'EU', 'web', 120000, 'c1', '2026-11-03T10:00:00Z'), ('s2', 'US', 'web', 30000, 'c2', '2026-11-01T10:00:00Z'),
			('s3', 'EU', 'phone', 50000, 'c1', '2026-11-02T10:00:00Z');`);
	await createTables(store);
});
afterAll(() => db.close());

/** What a test's host refuses staff, and how it is asked. */
export type Rules = {
	/** Resources `can` refuses staff `view` on, as `source:<id>` or `member:<id>`. */
	refuse?: readonly string[];
	/** Refuses staff every measure of the model, whatever its name. */
	refuseMeasures?: boolean;
	everyRead?: boolean;
	/** Who reads a sensitive member: `"finance"` alone, or nobody when left out. */
	sensitive?: "finance";
	/** With `sensitive`, whether staff are allowed too, for now: a host's answer can change. */
	staffSensitive?: boolean;
	/** The key of the world's dashboard (`default:<key>`), for a test that publishes over it. */
	key?: string;
	shape?: Shape;
	/** The dashboard's own filter for each source. */
	bySource?: Record<string, unknown>;
	/**
	 * What the host's own check throws for: `source:<id>` or `member:<id>` asked of `can`, and
	 * `sensitive:<id>` asked of `sensitive`.
	 */
	failing?: { for: readonly string[]; with: Error };
	onError?: (error: unknown) => void;
};

/** What the host was asked, in the order it was asked. */
type Question = { fn: "can" | "sensitive"; who: string; kind: string; id: string };

const isMeasure = (model: Model, id: string) => {
	const [source = "", name = ""] = id.split(".");
	return model.sources[source]?.measures[name] !== undefined;
};

/**
 * A server over the world with a test's rules. The rules can be changed while it runs
 * (`rules.refuse = [...]`): a host's answers change when a person's role does.
 */
export function serverWith(rules: Rules = {}) {
	const asked: Question[] = [];
	const model = modelOf(rules.shape);
	const live = { ...rules };
	const refused = (viewer: Viewer, resource: Resource) => {
		if (viewer.roles?.includes("staff") !== true) return false;
		if (resource.kind !== "source" && resource.kind !== "member") return false;
		if (live.refuse?.includes(`${resource.kind}:${resource.id}`) === true) return true;
		return (
			live.refuseMeasures === true && resource.kind === "member" && isMeasure(model, resource.id)
		);
	};
	const can = (viewer: Viewer, _verb: Verb, resource: Resource) => {
		const id = "id" in resource && typeof resource.id === "string" ? resource.id : "";
		asked.push({ fn: "can", who: viewer.id, kind: resource.kind, id });
		if (live.failing?.for.includes(`${resource.kind}:${id}`) === true) throw live.failing.with;
		return !refused(viewer, resource);
	};
	const sensitive = (viewer: Viewer, member: string) => {
		asked.push({ fn: "sensitive", who: viewer.id, kind: "member", id: member });
		if (live.failing?.for.includes(`sensitive:${member}`) === true) throw live.failing.with;
		return viewer.roles?.includes("finance") === true || live.staffSensitive === true;
	};
	const options = {
		drill: true,
		secret: "s".repeat(32),
		model,
		database: store,
		viewer: (request: Request) => VIEWERS[request.headers.get("x-viewer") ?? ""] ?? null,
		access: {
			can,
			...(rules.sensitive === "finance" ? { sensitive } : {}),
			...(rules.everyRead === true ? { everyRead: true as const } : {}),
		},
		connections: {
			main: postgresConnection({
				run: async (sql, params) =>
					(await db.query<unknown[]>(sql, [...params], { rowMode: "array" })).rows,
			}),
		},
		dashboards: [{ key: rules.key ?? "work", document: documentOf(rules.shape, rules.bySource) }],
		...(rules.onError === undefined ? {} : { onError: rules.onError }),
	} satisfies DashOptions;
	const dash = deriveDashboards(options);
	const call = async (path: string, who: "staff" | "finance", body?: unknown) => {
		const response = await dash.handler(
			new Request(`http://app.test/api/dashboards${path}`, {
				method: body === undefined ? "GET" : "POST",
				headers: { "x-viewer": who },
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
			}),
		);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an endpoint's answer, read field by field
		return { status: response.status, body: (await response.json()) as Answer };
	};
	/** The ids `can` was asked about, of one kind, each as often as it was asked. */
	const askedOf = (kind: "source" | "member") =>
		asked.filter((q) => q.fn === "can" && q.kind === kind).map((q) => q.id);
	return { dash, model, call, asked, askedOf, rules: live, viewers: VIEWERS };
}

export type World = ReturnType<typeof serverWith>;

/** An endpoint's answer, as far as these tests read it. */
export type Answer = {
	error?: { code: string; message: string; issues?: { message: string }[] };
	values?: unknown[];
	rows?: unknown[][];
	columns?: { id?: string; member?: string; labels?: Record<string, string> }[];
	sources?: { name: string; measures: { id: string }[]; dimensions: { id: string }[] }[];
	drill?: { execution: string; answer: string; withoutItems?: string[] };
	dashboardId?: string;
	revision?: number;
	head?: number;
	version?: number;
	draft?: { revision: number };
	summary?: {
		can: Record<"items" | "trend" | "breakdown", { ok: boolean; code?: string }>;
		itemCount?: unknown;
		offered?: { id: string }[];
		omitted?: boolean;
	};
	view?: {
		by: string;
		next?: string;
		columns?: { member: string }[];
		items?: { values: Record<string, unknown> }[];
		answer?: { rows: unknown[][] };
		drill?: { answer: string };
	};
	path?: { label: string; value: unknown }[];
	state?: unknown;
};

/** A count as a number, however the answer writes it. */
export function countOf(cell: unknown): number {
	const value = typeof cell === "object" && cell !== null && "v" in cell ? cell.v : cell;
	return Number(value);
}

/** Every source and member id the model declares: all a host may be asked about. */
export function declared(model: Model): { sources: Set<string>; members: Set<string> } {
	const members = Object.entries(model.sources).flatMap(([source, def]) =>
		[...Object.keys(def.measures), ...Object.keys(def.dimensions)].map(
			(name) => `${source}.${name}`,
		),
	);
	return { sources: new Set(Object.keys(model.sources)), members: new Set(members) };
}
