import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { adapter, add, ask, published, ready } from "./draft-fixture";

/**
 * The real draft endpoints, driven in random orders (fresh edits from stale tabs, retries of
 * batches already sent, undo, discard, reopening), recorded step by step and checked against
 * specs/Drafts.tla with `everystate conform`: every recorded run must be a behaviour of the
 * spec, so the store makes no step the spec forbids and keeps the spec's promises on each
 * run. The model check proves the promises for every order; this ties the model to the code.
 */
const SPECS = fileURLToPath(new URL("../../../specs/", import.meta.url));
const CLI = join(
	dirname(createRequire(import.meta.url).resolve("everystate")),
	"../bin/everystate.mjs",
);
const NAMES = ["a", "b", "c", "d", "e"] as const;

type Step =
	| { kind: "send"; at: number }
	| { kind: "type"; at: number }
	| { kind: "undo"; at: number }
	| { kind: "discard"; at: number }
	| { kind: "retry"; which: number }
	| { kind: "start" };
type Seen = { g: number; r: number };
type State = { gen: number; rev: number; open: boolean; doc: string[] };
/** With what the next batch is worked out from: whether typing was the last step, and what is typed. */
type Holds = { state: State; typing: boolean; text: string };
type Observation = { action?: string; params?: Record<string, unknown>; state: unknown };

const steps = fc.array(
	fc.oneof(
		{ weight: 4, arbitrary: fc.record({ kind: fc.constant("send" as const), at: fc.nat() }) },
		{ weight: 3, arbitrary: fc.record({ kind: fc.constant("type" as const), at: fc.nat() }) },
		{ weight: 3, arbitrary: fc.record({ kind: fc.constant("retry" as const), which: fc.nat() }) },
		{ weight: 2, arbitrary: fc.record({ kind: fc.constant("undo" as const), at: fc.nat() }) },
		{ weight: 1, arbitrary: fc.record({ kind: fc.constant("discard" as const), at: fc.nat() }) },
		{ weight: 1, arbitrary: fc.constant({ kind: "start" as const }) },
	),
	{ minLength: 4, maxLength: 14 },
);

/** A batch: a widget of its own, or (`typed`) one more key typed into the first widget, all one step. */
type Batch = { c: string; g: number; r: number; typed: boolean; text: string };

/** The batch a step sends: a fresh command against a state the draft had, or one sent before. */
function batchFor(
	step: Extract<Step, { kind: "send" | "type" | "retry" }>,
	sent: readonly Batch[],
	at: { pick: (n: number) => Seen; text: string },
): Batch | undefined {
	if (step.kind === "retry") return sent[step.which % Math.max(sent.length, 1)];
	const fresh = NAMES[sent.length];
	return fresh === undefined
		? undefined
		: { c: fresh, ...at.pick(step.at), typed: step.kind === "type", text: `${at.text}${fresh}` };
}

/** What the store holds for the run's draft, in the spec's terms (generations counted from 1). */
async function stored(title: string, first: number): Promise<Holds> {
	const dashboard = await adapter.findOne({
		table: "dd_dashboard",
		where: [{ field: "title", value: title }],
	});
	const draft = await adapter.findOne({
		table: "dd_dashboard_draft",
		where: [{ field: "dashboard_id", value: dashboard?.id }],
	});
	if (draft === null) throw new Error(`no draft of ${title}`);
	const spec = (typeof draft.spec === "string" ? JSON.parse(draft.spec) : draft.spec) as {
		widgets: Record<string, { description?: string }>;
	};
	const [last] = await adapter.findMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draft.id }],
		orderBy: [{ field: "seq", direction: "desc" }],
		limit: 1,
	});
	// What was typed is a letter for each batch, in the first widget's description.
	const text = spec.widgets.w1?.description ?? "";
	const open = draft.state === "open";
	// A closed draft keeps its last document on the row, but nobody edits or sees it.
	const state = {
		gen: Number(draft.generation) - first + 1,
		rev: Number(draft.revision),
		open,
		doc: open ? [...Object.keys(spec.widgets).filter((w) => w !== "w1"), ...Array.from(text)] : [],
	};
	return { state, text, typing: JSON.stringify(last?.body ?? null).includes("typing") };
}

/** One more letter typed into the first widget's description, as part of the step typing is. */
const typeIn = (title: string, { c, text }: Batch) => ({
	commandId: `${title}-${c}`,
	type: "widget.update",
	id: "w1",
	description: text,
	step: "typing",
});

const TAKEN_BACK = { undo: "Undo", discard: "Discard" } as const;

/** Runs the steps on a dashboard of its own, published once so a discard keeps it. */
async function record(run: number, plan: readonly Step[]): Promise<Observation[]> {
	const title = `Conform ${run}`;
	const id = await published(title, 1);
	await ask("/dashboards/draft/start", "admin", { dashboardId: id });
	// The stored generation this run starts at, read as is.
	const first = (await stored(title, 1)).state.gen;
	const { state: start } = await stored(title, first);
	const seen: Seen[] = [{ g: start.gen, r: start.rev }];
	const sent: Batch[] = [];
	const heard = new Map<string, { c: string; ok: boolean; inDraft: boolean }>();
	const trace: Observation[] = [{ state: start }];
	const generation = (g: number) => g + first - 1;
	const edit = (path: string, v: Seen, extra: object = {}) =>
		ask(path, "admin", {
			dashboardId: id,
			expectedRevision: v.r,
			expectedGeneration: generation(v.g),
			...extra,
		});
	/** Sends a batch, and keeps what its sender was told with whether the draft has it. */
	const send = async (batch: Batch) => {
		const { c, typed } = batch;
		const { status } = await edit("/dashboards/draft/apply", batch, {
			commands: [typed ? typeIn(title, batch) : add(`${title}-${c}`, c)],
		});
		const inDraft = (await stored(title, first)).state.doc.includes(c);
		const ok = status === 200;
		heard.set(`${c}:${String(ok)}:${String(inDraft)}`, { c, ok, inDraft });
	};
	for (const step of plan) {
		const pick = (n: number): Seen => seen[n % seen.length] ?? { g: start.gen, r: start.rev };
		let observation: Omit<Observation, "state">;
		if (step.kind === "send" || step.kind === "type" || step.kind === "retry") {
			// oxlint-disable-next-line no-await-in-loop -- read before the step
			const { typing, text } = await stored(title, first);
			const batch = batchFor(step, sent, { pick, text });
			if (batch === undefined) continue;
			if (step.kind !== "retry") sent.push(batch);
			const { c, g, r, typed } = batch;
			// oxlint-disable-next-line no-await-in-loop -- each step sees the one before
			await send(batch);
			observation = { action: "Send", params: { c, g, r, goesOn: typed && typing } };
		} else if (step.kind === "start") {
			// oxlint-disable-next-line no-await-in-loop -- in order
			await ask("/dashboards/draft/start", "admin", { dashboardId: id });
			observation = { action: "Start" };
		} else {
			const v = pick(step.at);
			// oxlint-disable-next-line no-await-in-loop -- in order
			await edit(`/dashboards/draft/${step.kind}`, v);
			observation = { action: TAKEN_BACK[step.kind], params: v };
		}
		// oxlint-disable-next-line no-await-in-loop -- read after the step
		const { state: after } = await stored(title, first);
		if (!seen.some((v) => v.g === after.gen && v.r === after.rev))
			seen.push({ g: after.gen, r: after.rev });
		trace.push({ ...observation, state: { ...after, heard: [...heard.values()] } });
	}
	return trace;
}

function conform(trace: readonly Observation[]) {
	const dir = mkdtempSync(join(tmpdir(), "drafts-trace-"));
	const file = join(dir, "run.jsonl");
	writeFileSync(file, trace.map((o) => JSON.stringify(o)).join("\n"));
	const run = spawnSync(
		process.execPath,
		[CLI, "conform", "-json", "-config", "DraftsConform.cfg", "-trace", file, "Drafts.tla"],
		{ cwd: SPECS, encoding: "utf8" },
	);
	const last = run.stdout.trim().split("\n").at(-1) ?? "";
	if (!last.startsWith("{")) throw new Error(`everystate gave no result: ${run.stderr}`);
	return JSON.parse(last) as { status: string; line?: number; message?: string };
}

beforeAll(() => ready);

describe("the draft store against specs/Drafts.tla", () => {
	let run = 0;

	it("makes only steps the spec allows, under retries, stale tabs, undo, discard and reopening", async () => {
		await fc.assert(
			fc.asyncProperty(steps, async (plan) => {
				run += 1;
				const trace = await record(run, plan);
				// On a mismatch, the message names the step the spec does not allow.
				expect(conform(trace)).toMatchObject({ status: "conforms" });
			}),
			{ numRuns: 25, seed: 113 },
		);
	});

	it("is not a rubber stamp: a run where an applied edit is missing is reported", () => {
		const initial = { state: { gen: 1, rev: 0, open: true, doc: [] } };
		const lost = {
			action: "Send",
			params: { c: "a", g: 1, r: 0, goesOn: false },
			state: { rev: 1, doc: [] },
		};
		expect(conform([initial, lost])).toMatchObject({ status: "mismatch" });
	});
});
