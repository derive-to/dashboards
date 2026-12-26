import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { queryInput } from "../src/mcp/query";
import {
	afterRevoked,
	builtWhileAllowed,
	drawnBy,
	everyRead,
	publishStored,
	type Reply,
} from "./column-script";
import {
	type Data,
	declaredMembers,
	declaredSources,
	GUESS,
	markedMembers,
	type Server,
	serverOf,
	valuesOf,
	WORLDS,
} from "./column-world";

/**
 * The column law: a person refused a column learns nothing of its values, whichever way they
 * read. For every world (`column-world.ts`: a guarded email or a guarded amount, guarded by the
 * host's `can` asked on every read or by `sensitive`) and every endpoint and agent op
 * (`column-script.ts`, held complete against the handler's own list):
 *
 * 1. no answer to the refused person holds a value of the column, and
 * 2. every answer is the same on two databases that differ only in the column's values, so
 *    nothing can be learned by grouping, listing, filtering, searching or ordering.
 *
 * The two databases rename the values one for one: which rows share a value and which have none
 * is the same in both, since a count and a count of different values stay open to everyone.
 *
 * It holds as well for a person the host allowed and then refused (`temp`): what they built on
 * the column while allowed (a widget, a filter, a lock, in a draft) answers them nothing once
 * they are refused, and cannot be published.
 */

/** Each request's own noise set aside: a sealed token's bytes (its length kept), times, durations, made-up ids. */
function steady(text: string): string {
	return text
		.replaceAll(/[\w-]{16}\.[\w-]{20,}/gu, (token) => `<sealed ${String(token.length)}>`)
		.replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/gu, "<time>")
		.replaceAll(/"durationMs":\d+/gu, '"durationMs":0')
		.replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu, "<id>");
}

/** One line of a stream: a tile's or a part's answer or refusal, what was opened, or the end. */
type Line = { i?: number; beside?: string; opened?: unknown };
const isLine = (value: unknown): value is Line =>
	typeof value === "object" &&
	value !== null &&
	["i", "done", "beside", "opened"].some((key) => key in value);

/** Where a line stands in asked order: what was opened, the tiles, the parts by path, the end. */
const placeOf = (line: Line) =>
	line.opened === undefined ? (line.i ?? (line.beside === undefined ? 1e6 : 1e5)) : -1;
const inOrder = (a: Line, b: Line) =>
	placeOf(a) - placeOf(b) || (a.beside ?? "").localeCompare(b.beside ?? "");

/**
 * An answer with each stream in the order it was asked. A stream gives its lines as they
 * finish, which says how long each took and nothing of what it holds.
 */
function inAskedOrder(value: unknown): unknown {
	if (Array.isArray(value)) {
		const items = value.map((item) => inAskedOrder(item));
		return items.every((item) => isLine(item)) ? items.toSorted(inOrder) : items;
	}
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, inAskedOrder(v)]));
}

/** An answer as the two databases are compared on it: in asked order, its noise set aside. */
const compared = (reply: Reply) => steady(JSON.stringify(inAskedOrder(reply.json)));

/** A sealed token is unreadable without the server's key: what could be read is what is outside one. */
const readable = (text: string) => text.replaceAll(/[\w-]{16}\.[\w-]{20,}/gu, "<sealed>");

type Run = {
	server: Server;
	stored: string;
	success: Reply[];
	/** `temp`'s requests after the host took the column away, and what was read of what they built. */
	temp: Reply[];
	finance: Reply[];
	ops: string[];
};

/** The person allowed the column, asked the same on the first database alone. */
async function allowedReads(server: Server, data: Data, stored: string): Promise<Reply[]> {
	// One database is enough to show the requests reach the column, and that some values are
	// listed to nobody.
	if (data !== "one") return [];
	return (await everyRead(server, "finance", { stored, link: new Map() })).replies;
}

async function runOn(world: (typeof WORLDS)[number], data: Data): Promise<Run> {
	const server = await serverOf(world, data);
	const stored = await publishStored(server);
	const built = await builtWhileAllowed(server, stored);
	const link = await drawnBy(server, "finance");
	server.revoke();
	const success = await everyRead(server, "success", { stored, link });
	// Before `finance` restores a version: so far both databases have the same versions.
	const temp = await afterRevoked(server, built);
	const finance = await allowedReads(server, data, stored);
	return { server, stored, success: success.replies, temp, finance, ops: success.ops };
}

/** The answers that hold a value of the guarded column, each as its path and what was asked. */
function leaks(replies: readonly Reply[], values: readonly string[]): string[] {
	return replies.flatMap((reply) => {
		const text = readable(reply.text);
		const found = values.find((value) => text.includes(value));
		return found === undefined ? [] : [`${reply.path} (${reply.label}): ${found}`];
	});
}

/** The answers that differ between the two databases, each as its path and what was asked. */
function differences(one: readonly Reply[], two: readonly Reply[]): string[] {
	if (one.length !== two.length)
		return [`${String(one.length)} answers on one database, ${String(two.length)} on the other`];
	return one.flatMap((reply, i) => {
		const other = two[i];
		const same =
			other !== undefined && reply.status === other.status && compared(reply) === compared(other);
		return same ? [] : [`${reply.path} (${reply.label})`];
	});
}

/** The ids of one kind the host's `can` was asked about. */
const questions = (asked: Server["asked"], kind: "member" | "source") =>
	asked.can.flatMap(({ resource }) => (resource.kind === kind ? [resource.id] : []));
const memberQuestions = (asked: Server["asked"]) => questions(asked, "member");

/** The ids among `ids` that are not in `declared`. */
const undeclared = (declared: ReadonlySet<string>, ids: readonly string[]) =>
	[...new Set(ids)].filter((id) => !declared.has(id));

/**
 * The column's values but the one the script itself guesses: `temp` wrote that guess into a
 * filter while allowed, and a dashboard's own words travel with its document.
 */
function unwritten(world: (typeof WORLDS)[number], data: Data): string[] {
	const guess = GUESS[world.column].value;
	const written = typeof guess === "number" ? [String(guess), (guess / 100).toFixed(2)] : [guess];
	return valuesOf(world.column, data).filter((value) => !written.includes(value));
}

/** The ids among `ids` that the model does not mark sensitive. */
const unmarked = (model: Server["model"], ids: readonly string[]) =>
	[...new Set(ids)].filter((id) => !markedMembers(model).has(id));

/** How many questions the host was put by the rule a world guards with. */
const questionsBy = (guard: "can" | "sensitive", asked: Server["asked"]) =>
	guard === "can" ? memberQuestions(asked).length : asked.sensitive.length;

/** The leads' emails a database holds: a column no field names. */
const leadsOf = (data: Data) =>
	valuesOf("email", data).filter((value) => value.includes("lead.") || value.includes("cold."));

/** Whether an answer holds a value of the guarded column. */
const holds = (reply: Reply, values: readonly string[]) => leaks([reply], values).length > 0;

describe.each(WORLDS)("a column guarded by $guard: $column", (world) => {
	let one: Run;
	let two: Run;
	beforeAll(async () => {
		one = await runOn(world, "one");
		two = await runOn(world, "two");
	}, 600_000);
	afterAll(async () => {
		await one.server.close();
		await two.server.close();
	});

	it("is read through every endpoint the handler lists and every op of the agent tools", () => {
		const asked = new Set(one.success.map((reply) => reply.path));
		const missed = one.server.dash.routes.map((route) => route.path).filter((p) => !asked.has(p));
		expect(missed).toEqual([]);
		expect([...new Set(one.ops)].toSorted()).toEqual([...queryInput.shape.op.options].toSorted());
		expect(asked.has("mcp:api")).toBe(true);
	});

	it("is never in an answer to the person refused it", () => {
		expect(leaks(one.success, valuesOf(world.column, "one"))).toEqual([]);
		expect(leaks(two.success, valuesOf(world.column, "two"))).toEqual([]);
	});

	it("changes no answer to the person refused it: both databases answer the same", () => {
		expect(differences(one.success, two.success)).toEqual([]);
	});

	it("answers nothing of it to a person refused after they built on it, and publishes none of it", () => {
		expect(leaks(one.temp, unwritten(world, "one"))).toEqual([]);
		expect(leaks(two.temp, unwritten(world, "two"))).toEqual([]);
		expect(differences(one.temp, two.temp)).toEqual([]);
		// Not vacuous: they did try to publish, and were refused by the rule the world guards with.
		const published = one.temp.filter((reply) => reply.path === "/dashboards/draft/publish");
		expect(published.map((reply) => reply.status)).toEqual([403, 403]);
	});

	it("is read by the person allowed it, through the same requests", () => {
		// Not vacuous: the requests do reach the column, and the other person is shown it.
		const values = valuesOf(world.column, "one");
		const shown = new Set(
			one.finance.filter((reply) => holds(reply, values)).map((reply) => reply.path),
		);
		expect([...shown].toSorted()).toEqual(
			expect.arrayContaining([
				"/dashboards/control-values",
				"/dashboards/open",
				"/dashboards/tile",
				"/dashboards/tiles",
				"/meta/values",
				"/query/batch",
				"/query/run",
				"mcp:ask",
				"mcp:open",
			]),
		);
	});

	it("lists a count's values to nobody when no field names the column", () => {
		expect(leaks([...one.finance, ...one.success], leadsOf("one"))).toEqual([]);
		expect(leaks([...two.finance, ...two.success], leadsOf("two"))).toEqual([]);
	});

	it("asks the host only about members its model declares, and `sensitive` only about those it marks", () => {
		// Every question the host was put, by every person, on every endpoint and agent op.
		const { model, asked } = one.server;
		expect(undeclared(declaredMembers(model), memberQuestions(asked))).toEqual([]);
		expect(undeclared(declaredSources(model), questions(asked, "source"))).toEqual([]);
		expect(unmarked(model, asked.sensitive)).toEqual([]);
		// Not vacuous: the host was asked, by the rule its world guards with.
		expect(questionsBy(world.guard, asked)).toBeGreaterThan(0);
	});
});
