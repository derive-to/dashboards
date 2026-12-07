import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { builtInId } from "../src/dashboard-id";
import { adapter, add, ask, ready } from "./draft-fixture";

/**
 * Two authors editing and publishing one dashboard through the real endpoints, in random
 * orders (edits from another tab while a publish waits, stale heads, lost replies and their
 * retries, reopening after a publish), recorded step by step and checked against
 * specs/Publish.tla with `everystate conform`. A publish is one request here, so the spec's
 * Send and Read are left unlogged (`-hidden 2`) and its Commit is the logged step.
 */
const SPECS = fileURLToPath(new URL("../../../specs/", import.meta.url));
const CLI = join(
	dirname(createRequire(import.meta.url).resolve("everystate")),
	"../bin/everystate.mjs",
);
const AUTHORS = { ada: "admin", grace: "narrow" } as const;
const USER_OF = { u1: "ada", u3: "grace" } as const;
type Name = keyof typeof AUTHORS;
const NAMES = Object.keys(AUTHORS) as Name[];

type Step =
	| { kind: "edit" | "reopen" | "ask"; who: number }
	| { kind: "send"; who: number; lost: boolean };
type Request = [Name, number, number];
type Pending = { r: Request; expRev: number; expHead: number };
type Heard = { a: Name; r: Request; outcome: string; n: number };
type DraftState = { state: string; rev: number; gen: number; closedBy: Request | [] };
type Observed = {
	head: number;
	versions: { n: number; a: Name; r: Request; "...": 0 }[];
	draft: Record<Name, DraftState>;
	heard: Heard[];
};
type Observation = { action?: string; params?: Record<string, unknown>; state: unknown };

const who = fc.nat({ max: NAMES.length - 1 });
const steps = fc.array(
	fc.oneof(
		{ weight: 2, arbitrary: fc.record({ kind: fc.constant("edit" as const), who }) },
		{ weight: 2, arbitrary: fc.record({ kind: fc.constant("reopen" as const), who }) },
		{ weight: 3, arbitrary: fc.record({ kind: fc.constant("ask" as const), who }) },
		{
			weight: 5,
			// One reply in four is lost, and the client sends the same request again.
			arbitrary: fc.record({
				kind: fc.constant("send" as const),
				who,
				lost: fc.nat({ max: 3 }).map((n) => n === 0),
			}),
		},
	),
	{ minLength: 8, maxLength: 24 },
);

/** The spec's outcome for a publish answer. */
function outcomeOf(status: number, code: string | undefined): string {
	if (status === 200) return "ok";
	const outcome = {
		REQUEST_REUSED: "reused",
		DRAFT_CLOSED: "closed",
		DRAFT_CONFLICT: "conflict",
		HEAD_MOVED: "review",
		RETRYABLE: "retryable",
	}[code ?? ""];
	if (outcome === undefined)
		throw new Error(`a publish answer the spec has no outcome for: ${code}`);
	return outcome;
}

const requestOf = (id: unknown): Request | [] => {
	if (typeof id !== "string") return [];
	const [a, g, r] = id.split(":");
	return [a as Name, Number(g), Number(r)];
};

/**
 * The fixture's built-in dashboard: any author may draft it before its first version, which a
 * custom dashboard allows only its owner. Each run starts it again from no rows.
 */
const BUILT_IN = "tasks";
const builtInRow = () =>
	adapter.findOne({ table: "dd_dashboard", where: [{ field: "key", value: BUILT_IN }] });

async function reset() {
	const dashboard = await builtInRow();
	if (dashboard === null) return;
	const where = [{ field: "dashboard_id", value: dashboard.id }];
	const drafts = await adapter.findMany({ table: "dd_dashboard_draft", where });
	await Promise.all(
		drafts.map((d) =>
			adapter.deleteMany({
				table: "dd_dashboard_draft_command",
				where: [{ field: "draft_id", value: d.id }],
			}),
		),
	);
	await adapter.deleteMany({ table: "dd_dashboard_draft", where });
	await adapter.deleteMany({ table: "dd_dashboard_version", where });
	await adapter.deleteMany({
		table: "dd_dashboard",
		where: [{ field: "id", value: dashboard.id }],
	});
}

/** What the store holds for the run's dashboard, in the spec's terms. */
async function stored(first: Record<Name, number>): Promise<Omit<Observed, "heard">> {
	const dashboard = await builtInRow();
	const id = dashboard?.id;
	const rows = await adapter.findMany({
		table: "dd_dashboard_version",
		where: [{ field: "dashboard_id", value: id }],
	});
	const drafts = await adapter.findMany({
		table: "dd_dashboard_draft",
		where: [{ field: "dashboard_id", value: id }],
	});
	const draft = {} as Record<Name, DraftState>;
	for (const row of drafts) {
		const name = USER_OF[String(row.author_id) as keyof typeof USER_OF];
		draft[name] = {
			state: String(row.state),
			rev: Number(row.revision),
			gen: Number(row.generation) - first[name] + 1,
			closedBy: requestOf(row.closed_by),
		};
	}
	return {
		head: Number(dashboard?.current_version ?? 0),
		versions: rows.map((v) => ({
			n: Number(v.n),
			a: USER_OF[String(v.author_id) as keyof typeof USER_OF],
			r: requestOf(v.request_id) as Request,
			"...": 0,
		})),
		draft,
	};
}

/** One author's client: what it shows and the publish it waits on (packages/react/src/draft.ts). */
type Client = { pending?: Pending; done: Set<string> };
const key = (r: Request) => r.join(":");

/** Runs the steps on the built-in, which both authors draft, and returns what was observed. */
async function record(run: number, plan: readonly Step[]): Promise<Observation[]> {
	await reset();
	const id = builtInId(BUILT_IN);
	for (const name of NAMES) {
		// oxlint-disable-next-line no-await-in-loop -- each author's draft in turn
		await ask("/dashboards/draft/start", AUTHORS[name], { dashboardId: id });
	}
	const first = { ada: 1, grace: 1 };
	for (const [name, d] of Object.entries((await stored(first)).draft)) first[name as Name] = d.gen;
	const clients: Record<Name, Client> = { ada: { done: new Set() }, grace: { done: new Set() } };
	const heard: Heard[] = [];
	let made = 0;
	const observe = async () => ({ ...(await stored(first)), heard: [...heard] });
	const trace: Observation[] = [{ state: await observe() }];
	const edit = (name: Name, d: DraftState) => {
		made += 1;
		return ask("/dashboards/draft/apply", AUTHORS[name], {
			dashboardId: id,
			expectedRevision: d.rev,
			expectedGeneration: d.gen + first[name] - 1,
			commands: [add(`pc${run}-${made}`, `${name}${made}`)],
		});
	};
	for (const step of plan) {
		const name = NAMES[step.who] ?? "ada";
		const client = clients[name];
		// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
		const now = await stored(first);
		const d = now.draft[name];
		// oxlint-disable-next-line no-await-in-loop -- in order
		const action = await perform(step, { name, client, d, head: now.head, edit, send, reopen });
		if (action === undefined) continue;
		// oxlint-disable-next-line no-await-in-loop -- read after the step
		trace.push({ ...action, state: await observe() });
	}
	return trace;

	/** An edit after a publish: the next draft starts, and the edit lands on it. */
	async function reopen(name: Name) {
		await ask("/dashboards/draft/start", AUTHORS[name], { dashboardId: id });
		const d = (await stored(first)).draft[name];
		await edit(name, d);
	}

	async function send(name: Name, p: Pending, lost: boolean) {
		const answer = await ask("/dashboards/draft/publish", AUTHORS[name], {
			dashboardId: id,
			expectedRevision: p.expRev,
			expectedGeneration: p.r[1] + first[name] - 1,
			requestId: key(p.r),
			head: p.expHead,
		});
		const outcome = outcomeOf(answer.status, answer.body.error?.code);
		if (lost || outcome === "retryable") return;
		heard.push({ a: name, r: p.r, outcome, n: outcome === "ok" ? Number(answer.body.version) : 0 });
		clients[name].done.add(key(p.r));
		delete clients[name].pending;
	}
}

type Context = {
	name: Name;
	client: Client;
	d: DraftState;
	head: number;
	edit: (name: Name, d: DraftState) => Promise<unknown>;
	send: (name: Name, p: Pending, lost: boolean) => Promise<void>;
	reopen: (name: Name) => Promise<void>;
};

/** Does one step as the spec's client would; undefined when the client would not take it. */
async function perform(step: Step, c: Context): Promise<Omit<Observation, "state"> | undefined> {
	const { name, client, d } = c;
	const params = { a: name };
	if (step.kind === "send") {
		if (client.pending === undefined) return undefined;
		await c.send(name, client.pending, step.lost);
		return {};
	}
	if (step.kind === "edit") {
		if (d.state !== "open") return undefined;
		await c.edit(name, d);
		return { action: "Edit", params };
	}
	if (client.pending !== undefined) return undefined;
	if (step.kind === "reopen") {
		if (d.state !== "closed") return undefined;
		await c.reopen(name);
		return { action: "Reopen", params };
	}
	const r: Request = [name, d.gen, d.rev];
	if (d.state !== "open" || client.done.has(key(r))) return undefined;
	client.pending = { r, expRev: d.rev, expHead: c.head };
	return { action: "Ask", params };
}

function conform(trace: readonly Observation[]) {
	const dir = mkdtempSync(join(tmpdir(), "publish-trace-"));
	const file = join(dir, "run.jsonl");
	writeFileSync(file, trace.map((o) => JSON.stringify(o)).join("\n"));
	const run = spawnSync(
		process.execPath,
		[
			CLI,
			"conform",
			"-json",
			"-hidden",
			"2",
			"-config",
			"PublishConform.cfg",
			"-trace",
			file,
			"Publish.tla",
		],
		{ cwd: SPECS, encoding: "utf8" },
	);
	const last = run.stdout.trim().split("\n").at(-1) ?? "";
	if (!last.startsWith("{")) throw new Error(`everystate gave no result: ${run.stderr}`);
	return JSON.parse(last) as { status: string; line?: number; message?: string };
}

beforeAll(() => ready);

describe("publishing against specs/Publish.tla", () => {
	let run = 0;

	it("makes only steps the spec allows, for two authors under stale heads, other tabs and lost replies", async () => {
		await fc.assert(
			fc.asyncProperty(steps, async (plan) => {
				run += 1;
				const trace = await record(run, plan);
				// On a mismatch, the message names the step the spec does not allow.
				expect(conform(trace)).toMatchObject({ status: "conforms" });
			}),
			{ numRuns: 40, seed: 114 },
		);
	});

	it("is not a rubber stamp: a retry answered with a second version is reported", () => {
		const open = { state: "open", rev: 0, gen: 1, closedBy: [] };
		const draft = { ada: open, grace: open };
		const initial = { state: { head: 0, versions: [], draft, heard: [] } };
		const twice = {
			state: {
				head: 2,
				versions: [
					{ n: 1, a: "ada", r: ["ada", 1, 0], "...": 0 },
					{ n: 2, a: "ada", r: ["ada", 1, 0], "...": 0 },
				],
			},
		};
		expect(conform([initial, twice])).toMatchObject({ status: "mismatch" });
	});
});
