import { setTimeout } from "node:timers/promises";
import {
	CONTEXT_HEADER,
	canonical,
	createDashEndpoint,
	type Doc,
	defineContext,
	defineModel,
	encodeContext,
	type Resource,
	type Verb,
	type Viewer,
	type Widget,
} from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { deriveDashboards, memoryNotes, notes, postgresConnection } from "../src/index";

/**
 * The law of an opening: `open(parts)[i] == part i asked alone`, for every mix of permissions.
 *
 * The world is every subset of six things a host may refuse (a source, a field, a sensitive
 * field, another source, a field of it, the time its rows are listed by), so its 64 people hold
 * every mix there is; each opens a dashboard whose widgets read different ones of them, with
 * `everyRead` on and off, and one or six tiles at a time. Every person's calls run beside every
 * other's on one server. For each person:
 *
 * - each tile, and each part read beside the dashboard, is what its own request gives them, the
 *   same answer or the same refusal, whatever became of the others;
 * - the host is asked exactly the questions those requests would ask between them, each once;
 * - the viewer, the context and the document are asked for once.
 */
const REFUSABLE = [
	"source:task",
	"member:task.status",
	"sensitive:task.owner",
	"source:person",
	"member:person.team",
	"member:task.createdAt",
] as const;
const PEOPLE = Array.from({ length: 2 ** REFUSABLE.length }, (_, mix) => String(mix));
const refusedTo = (id: string) =>
	new Set<string>(REFUSABLE.filter((_, bit) => Math.floor(Number(id) / 2 ** bit) % 2 === 1));

const tenant = { columns: { org: "org_id" } };
const text = (column: string) => ({ kind: "string", column, collation: "binary" }) as const;
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant,
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				status: text("status"),
				owner: { ...text("owner"), sensitive: true },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
			records: { order: [["createdAt", "desc"]], columns: ["status", "createdAt"] },
		},
		person: {
			table: "person",
			in: "main",
			key: ["id"],
			tenant,
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { team: text("team") },
		},
	},
});

const reading = (source: "task" | "person", by?: string): Widget => ({
	kind: by === undefined ? "number" : "bar",
	title: `${source} ${by ?? ""}`,
	queries: {
		main: {
			kind: "aggregate",
			source,
			measures: [{ id: "n", measure: `${source}.count` }],
			...(by === undefined ? {} : { dimensions: [{ id: "d", member: `${source}.${by}` }] }),
		},
	},
});
const WIDGETS: Record<string, Widget> = {
	tasks: reading("task"),
	byStatus: reading("task", "status"),
	byOwner: reading("task", "owner"),
	people: reading("person"),
	byTeam: reading("person", "team"),
	// The same tile twice: neither answer may lean on the other's.
	byStatusAgain: reading("task", "status"),
};
const doc: Doc = {
	specVersion: 1,
	meta: { title: "Mixed" },
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: Object.keys(WIDGETS).map((widget, y) => ({ widget, x: 0, y, w: 6, h: 1 })),
		},
	],
	widgets: WIDGETS,
	controls: [],
	scope: { bySource: {} },
};
/** The tiles asked for: every widget's, and one of a widget the dashboard does not have. */
const TILES = [...Object.keys(WIDGETS), "gone"].map((widgetId) => ({ widgetId }));
const FIRST = 3;

const db = new PGlite();
beforeAll(async () => {
	await db.exec(`${foldFunctionSql()};
		CREATE TABLE task (id text PRIMARY KEY, org_id text, owner text, status text, created_at timestamptz);
		CREATE TABLE person (id text PRIMARY KEY, org_id text, team text);
		INSERT INTO task VALUES ('t1', 'a', 'ann', 'open', '2026-11-01'), ('t2', 'a', 'bo', 'done', '2026-11-02'), ('t3', 'b', 'cy', 'open', '2026-11-03');
		INSERT INTO person VALUES ('p1', 'a', 'red'), ('p2', 'a', 'blue'), ('p3', 'b', 'red');`);
});
afterAll(() => db.close());

type World = { everyRead: boolean; concurrency: number; resolves: boolean };

/** A host's own part of the board, refused to whoever may not view the people it is about. */
const team = createDashEndpoint("/team", {
	method: "POST",
	access: { kind: "can", verb: "view", resource: () => ({ kind: "source", id: "person" }) },
	parse: (body) => body,
	beside: (dashboardId) => ({ dashboardId }),
	handler: () => ({ team: ["ann", "bo"] }),
});

/** The server of one world, and what each request made its host answer, in order. */
function serverOf({ everyRead, concurrency, resolves }: World) {
	const told = new WeakMap<Request, string[]>();
	const asked = (request: Request | undefined, what: string) => {
		if (request === undefined) throw new Error(`${what} was asked for outside a request`);
		told.set(request, [...(told.get(request) ?? []), what]);
	};
	const resolve = (_given: unknown, { request }: { request: Request }) => {
		asked(request, "context");
		return {};
	};
	const { handler } = deriveDashboards({
		model,
		drill: true,
		secret: "a secret of thirty-two bytes or more",
		viewer: (request) => {
			asked(request, "viewer");
			const id = request.headers.get("x-viewer");
			return id === null ? null : { id, tenant: { org: "a" }, roles: [] };
		},
		context: defineContext({ schema: z.unknown(), ...(resolves ? { resolve } : {}) }),
		access: {
			everyRead,
			can: async (viewer: Viewer, verb: Verb, resource: Resource, at) => {
				asked(at?.request, canonical([verb, resource]));
				// Answers come back out of order, as a host's own reads do.
				await setTimeout(Number(viewer.id) % 3);
				if (resource.kind === "dashboard") return resource.id !== "secret";
				return !("id" in resource && refusedTo(viewer.id).has(`${resource.kind}:${resource.id}`));
			},
			sensitive: (viewer: Viewer, member: string) =>
				!refusedTo(viewer.id).has(`sensitive:${member}`),
		},
		connections: {
			main: postgresConnection({
				run: async (sql, params) =>
					(await db.query<unknown[]>(sql, [...params], { rowMode: "array" })).rows,
			}),
		},
		hosted: {
			get: (_id, { request }) => {
				asked(request, "document");
				return { title: "Mixed", version: 3, document: doc };
			},
		},
		resolveDocument: (document, { request }) => {
			asked(request, "resolved");
			return { ...document, meta: { title: "Mixed, as read" } };
		},
		plugins: [
			notes({ store: memoryNotes() }),
			{ id: "team", version: "1.0.0", endpoints: { team } },
		],
		query: { concurrency },
	});
	return async (path: string, id: string, body: unknown) => {
		const request = new Request(`http://app.test/api/dashboards${path}`, {
			method: path === "/meta" ? "GET" : "POST",
			headers: { "x-viewer": id },
			...(path === "/meta" ? {} : { body: JSON.stringify(body) }),
		});
		const response = await handler(request);
		const lines = (await response.text()).trim().split("\n");
		return {
			status: response.status,
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- read as nothing is known of it
			lines: lines.map((line) => JSON.parse(line, unsealed) as unknown),
			asked: told.get(request) ?? [],
		};
	};
}

/**
 * What two answers to one question never share: a drill's seals, made afresh for each answer, and
 * when it was read. Each is told only as being there.
 */
const EACH_ITS_OWN = new Set(["computedAt", "dataThrough", "durationMs"]);
const SEALS = new Set(["execution", "answer"]);
const unsealed = (key: string, value: unknown): unknown =>
	EACH_ITS_OWN.has(key) || (SEALS.has(key) && typeof value === "string") ? "its own" : value;

const D = { dashboardId: "mixed" };
const field = (value: unknown, name: string): unknown =>
	typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined;

/** A part's own answer as an opening's line says it: the value, or its refusal. */
const said = ({ status, lines }: { status: number; lines: unknown[] }) =>
	status === 200 ? { ok: true, result: lines[0] } : { ok: false, error: field(lines[0], "error") };

/** Lines by the part each answers, one each: they come in the order they finished. */
const byPart = (lines: readonly unknown[]) => {
	const parts = lines.map((line): [string, unknown] => [
		String(field(line, "i") ?? field(line, "beside")),
		line,
	]);
	expect(new Set(parts.map(([part]) => part)).size).toBe(lines.length);
	return Object.fromEntries(parts);
};

/** What only a request itself asks for, once, whatever it is for. */
const ONCE = new Set(["viewer", "context", "document", "resolved"]);
const questions = (asked: readonly string[]) => asked.filter((what) => !ONCE.has(what));

async function check(server: ReturnType<typeof serverOf>, id: string, { resolves }: World) {
	// A host that resolves its context by what a call reads for is asked for the catalog apart.
	const beside = resolves ? ["/notes/list"] : ["/meta", "/notes/list", "/team"];
	const [opened, document, tiles, others] = await Promise.all([
		server("/dashboards/open", id, {
			...D,
			tiles: TILES.slice(0, FIRST),
			after: TILES.slice(FIRST),
			beside,
		}),
		server("/dashboards/get", id, D),
		Promise.all(TILES.map((tile) => server("/dashboards/tile", id, { ...D, ...tile }))),
		Promise.all(beside.map((path) => server(path, id, D))),
	]);
	const [first, ...rest] = opened.lines;
	expect(field(field(first, "opened"), "dashboard")).toEqual(document.lines[0]);
	expect(rest.at(-1)).toEqual({ done: true });
	expect(byPart(rest.slice(0, -1))).toEqual(
		byPart([
			...tiles.map((alone, i) => ({ i, ...said(alone) })),
			...others.map((alone, i) => ({ beside: beside[i], ...said(alone) })),
		]),
	);

	const alone = [document, ...tiles, ...others].flatMap((part) => questions(part.asked));
	expect(questions(opened.asked).toSorted()).toEqual([...new Set(alone)].toSorted());
	expect(opened.asked.filter((what) => ONCE.has(what)).toSorted()).toEqual(
		resolves ? ["context", "document", "resolved", "viewer"] : ["document", "resolved", "viewer"],
	);
	return tiles.map((tile) => tile.status);
}

const WORLDS: readonly World[] = [
	{ everyRead: true, concurrency: 6, resolves: false },
	{ everyRead: true, concurrency: 1, resolves: true },
	{ everyRead: false, concurrency: 6, resolves: true },
];

/** The lines of a response, one at a time, as they come. */
async function* linesAsTheyCome(response: Response): AsyncGenerator<unknown, void> {
	for await (const chunk of response.body?.pipeThrough(new TextDecoderStream()) ?? [])
		yield* chunk
			.trim()
			.split("\n")
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- read as nothing is known of it
			.map((line) => JSON.parse(line) as unknown);
}

describe("a dashboard opened in one request", () => {
	it.each(WORLDS)(
		"gives each part what its own request gives, for every mix of permissions, asking each question once: $everyRead $concurrency $resolves",
		async (world) => {
			const server = serverOf(world);
			const statuses = await Promise.all(PEOPLE.map((id) => check(server, id, world)));
			// The world does mix them: with every read asked about, dashboards answer in many ways.
			const ways = new Set(statuses.map((each) => each.join(" "))).size;
			expect(ways > 8).toBe(world.everyRead);
		},
	);

	it("sends nothing at all of a dashboard its reader may not view", async () => {
		const server = serverOf({ everyRead: true, concurrency: 6, resolves: false });
		const refused = await server("/dashboards/open", "0", {
			dashboardId: "secret",
			tiles: TILES,
			beside: ["/meta"],
		});
		expect(refused.status).toBe(403);
		expect(refused.lines).toEqual([{ error: expect.objectContaining({ code: "FORBIDDEN" }) }]);
		expect(refused.asked).toEqual([
			"viewer",
			canonical(["view", { kind: "dashboard", id: "secret" }]),
		]);
	});

	it("gives the document, and what is beside it, while its tiles are held up", async () => {
		const gate = Promise.withResolvers<null>();
		const { handler } = deriveDashboards({
			model,
			viewer: () => ({ id: "ann", tenant: { org: "a" }, roles: [] }),
			access: { can: () => true },
			connections: { main: postgresConnection({ run: () => Promise.resolve([[1]]) }) },
			hosted: { get: () => ({ title: "Mixed", version: 3, document: doc }) },
			plugins: [
				{
					id: "slow",
					version: "1.0.0",
					hooks: {
						before: [
							{
								matcher: (path) => path === "/dashboards/tiles",
								handler: async () => {
									await gate.promise;
								},
							},
						],
					},
				},
			],
		});
		const response = await handler(
			new Request("http://app.test/api/dashboards/dashboards/open", {
				method: "POST",
				body: JSON.stringify({ ...D, tiles: [{ widgetId: "tasks" }], beside: ["/meta"] }),
			}),
		);
		const lines = linesAsTheyCome(response);
		const next = async () => (await lines.next()).value;
		expect(await next()).toHaveProperty("opened.dashboard.version", 3);
		expect(await next()).toMatchObject({ beside: "/meta", ok: true });
		gate.resolve(null);
		expect(await next()).toMatchObject({ i: 0, ok: true });
		expect(await next()).toEqual({ done: true });
	});

	it("says the context it was read under, given to a server call or in its header", async () => {
		const { api } = deriveDashboards({
			model,
			viewer: () => ({ id: "ann", tenant: { org: "a" }, roles: [] }),
			access: { can: () => true },
			context: defineContext({ schema: z.object({ team: z.string() }).optional() }),
			connections: { main: postgresConnection({ run: () => Promise.resolve([[1]]) }) },
			hosted: { get: () => ({ title: "Mixed", version: 3, document: doc }) },
		});
		const headers = { [CONTEXT_HEADER]: encodeContext({ team: "south" }) };
		const openedWith = async (more: { context?: { team: string } | undefined }) => {
			const lines = await api.open({ body: D, headers, ...more });
			const { value }: { value?: unknown } = await lines.next();
			return value;
		};
		const under = (context: string | null) => ({ opened: { context } });
		expect(await openedWith({})).toMatchObject(under(encodeContext({ team: "south" })));
		const north = { context: { team: "north" } };
		expect(await openedWith(north)).toMatchObject(under(encodeContext(north.context)));
		expect(await openedWith({ context: undefined })).toMatchObject(under(null));
	});
});
