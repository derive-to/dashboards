import { type CommandBody, canonical } from "@derive-to/dashboards-core";
import { beforeAll, describe, expect, it } from "vitest";
import { adapter, add, ask, published, ready } from "./draft-fixture";

beforeAll(() => ready);

/**
 * Undo's law, through the store and the endpoints: after any sequence of edits, each undo
 * gives back exactly the document the draft had before that edit, down to where it started.
 * Checked on every sequence of two or three edits from a small set that adds, renames,
 * moves, removes and adds tabs, including edits that touch what an earlier one made.
 */

type Edit = { commandId: string } & Record<string, unknown>;

const EDITS: readonly (readonly Edit[])[] = [
	[add("e-a", "a")],
	[{ commandId: "e-r", type: "widget.update", id: "w1", title: "Renamed" }],
	[
		{
			commandId: "e-m",
			type: "widget.move",
			id: "w1",
			tab: "main",
			at: { x: 6, y: 0, w: 4, h: 2 },
		},
	],
	[{ commandId: "e-t", type: "tab.add", id: "more", title: "More" }],
	[{ commandId: "e-x", type: "widget.remove", id: "w1" }],
];

const SEQUENCES = EDITS.flatMap((a, i) =>
	EDITS.flatMap((b, j) => [
		[a, b].map((edit, k) => ({ edit, k: `${String(i)}${String(j)}${String(k)}` })),
		...EDITS.map((c, l) =>
			[a, b, c].map((edit, k) => ({ edit, k: `${String(i)}${String(j)}${String(l)}${String(k)}` })),
		),
	]),
);

/** The same edit under fresh command ids, so a sequence may repeat one. */
const fresh = (edit: readonly Edit[], k: string) =>
	edit.map((c) => ({ ...c, commandId: `${c.commandId}-${k}` }));

/**
 * Whether the open draft's row sums up its stored commands: its undo steps are their edits,
 * the widgets it names are theirs, and its next sequence number is past every one of them.
 * An edit reads only the row, so a summary that drifted would show wrong steps and marks.
 */
async function summaryHolds(id: string): Promise<boolean> {
	const row = await adapter.findOne({
		table: "dd_dashboard_draft",
		where: [
			{ field: "dashboard_id", value: id },
			{ field: "state", value: "open" },
		],
	});
	if (row === null) return true;
	const commands = await adapter.findMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: row["id"] }],
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- bodies were checked when applied
	// The widgets the kept commands move: a push from another tile's change is not one.
	const named = commands.flatMap((c) => {
		const body = c["body"] as CommandBody;
		return body.type === "widget.move" ? [body.id] : [];
	});
	const seqs = commands.map((c) => Number(c["seq"]));
	return (
		Number(row["steps"]) === new Set(commands.map((c) => c["revision"])).size &&
		canonical(row["named"]) === canonical([...new Set(named)].toSorted()) &&
		Number(row["next_seq"]) > Math.max(-1, ...seqs)
	);
}

/** Applies a sequence to the draft and keeps each document it passes through; a refused edit is skipped. */
async function applyAll(id: string, sequence: (typeof SEQUENCES)[number]) {
	const start = (await ask("/dashboards/draft/start", "admin", { dashboardId: id })).body;
	const docs = [start.doc];
	let revision = Number(start.revision);
	for (const { edit, k } of sequence) {
		// oxlint-disable-next-line no-await-in-loop -- edits apply in order
		const applied = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: revision,
			commands: fresh(edit, k),
		});
		const draft = applied.body.draft;
		if (draft !== undefined) {
			docs.push(draft.doc);
			revision = draft.revision;
		}
		// oxlint-disable-next-line no-await-in-loop -- the row is read after each edit
		if (!(await summaryHolds(id))) drifted.push(`after ${k}`);
	}
	return { docs, revision };
}

/** Undoes every edit, naming each step whose document is not the one before that edit. */
async function undoAll(id: string, applied: Awaited<ReturnType<typeof applyAll>>, name: string) {
	const failures: string[] = [];
	let { revision } = applied;
	for (let at = applied.docs.length - 2; at >= 0; at -= 1) {
		// oxlint-disable-next-line no-await-in-loop -- each undo steps from the last
		const back = await ask("/dashboards/draft/undo", "admin", {
			dashboardId: id,
			expectedRevision: revision,
		});
		revision = Number(back.body.draft?.revision);
		// Compared as canonical JSON: the store keeps documents as jsonb, which orders keys its own way.
		if (canonical(back.body.draft?.doc ?? null) !== canonical(applied.docs[at] ?? null))
			failures.push(`${name} at ${String(at)}`);
		// oxlint-disable-next-line no-await-in-loop -- and after each undo
		if (!(await summaryHolds(id))) failures.push(`${name}: summary at ${String(at)}`);
	}
	await ask("/dashboards/draft/discard", "admin", { dashboardId: id, expectedRevision: revision });
	return failures;
}

/** Every edit after which the draft row's summary did not match its commands. */
const drifted: string[] = [];

describe("undo", () => {
	it("steps back through any sequence of edits to exactly each earlier document", async () => {
		const id = await published("UndoLaw", 1);
		const failures: string[] = [];
		for (const sequence of SEQUENCES) {
			// oxlint-disable-next-line no-await-in-loop -- one sequence after another, on one draft
			const applied = await applyAll(id, sequence);
			// oxlint-disable-next-line no-await-in-loop -- then back through it
			failures.push(...(await undoAll(id, applied, sequence.map((s) => s.k).join(","))));
		}
		expect(failures).toEqual([]);
		expect(drifted).toEqual([]);
	}, 120_000);
});
