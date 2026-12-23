import {
	type Author,
	type CommandBody,
	commandsBetween,
	type DashAdapter,
	type Doc,
	type Draft,
	type EditStep,
	type EditSteps,
	type Row,
	reduceAll,
	type Tenant,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { type Kept, keptColumns, keptCommands, keptOf, writeCommands } from "./commands";
import { stepsOf } from "./commit";
import { openFresh } from "./drafts";
import { documentIn } from "./reader";
import {
	advanceDraft,
	baseDoc,
	dashboardRow,
	draftOf,
	draftRow,
	expectRevision,
	inTransaction,
	now,
	openDraft,
} from "./rows";

/**
 * Taking back steps: of the author's open draft, or of the version they published last. A draft
 * is the document it started from with its commands applied, so it is rebuilt without the steps
 * taken back; a published version keeps the steps it was made in, so the same is done on the
 * version before it, and what that changes is a new draft's first step.
 */

type ByAuthor = { tenant: Tenant; id: string; author: Author };

type Undo = ByAuthor & {
	expectedGeneration?: number;
	expectedRevision: number;
	count?: number;
	published?: number;
};

const nothingToUndo = () =>
	new HttpError(409, "NOTHING_TO_UNDO", "The draft has no edits left to undo.");

/** A document rebuilt from the commands that stay; they applied before, in this order, so they do again. */
function rebuilt(base: Doc, commands: readonly CommandBody[]): Doc {
	const outcome = reduceAll(base, commands);
	if (outcome.ok) return outcome.doc;
	throw new HttpError(409, "EDIT_REFUSED", outcome.issue.message, { issues: [outcome.issue] });
}

/** The kept commands of the last `count` steps, and the ones before them. */
function parted(kept: readonly Kept[], count: number) {
	const steps = [...new Set(kept.map((k) => k.revision))].toSorted((a, b) => a - b);
	const back = new Set(steps.slice(-count));
	return {
		undone: kept.filter((k) => back.has(k.revision)),
		remaining: kept.filter((k) => !back.has(k.revision)),
	};
}

async function undoInDraft(tx: DashAdapter, a: Undo) {
	const { row } = await openDraft(tx, a);
	expectRevision(row, a.expectedRevision);
	const kept = await keptCommands(tx, row.id);
	if (kept.length === 0) throw nothingToUndo();
	const { undone, remaining } = parted(kept, a.count ?? 1);
	const doc = rebuilt(
		baseDoc(row),
		remaining.map((k) => k.body),
	);
	const revision = Number(row.revision) + 1;
	const set = { spec: doc, revision, ...keptColumns(remaining), updated_at: now() };
	await advanceDraft(tx, row, set);
	const steps = [...new Set(undone.map((k) => k.revision))];
	await tx.deleteMany({
		table: "dd_dashboard_draft_command",
		where: [
			{ field: "draft_id", value: row.id },
			{ field: "revision", op: "in", value: steps },
		],
	});
	return { draft: draftOf({ ...row, ...set }), undone: undone.map((k) => k.body) };
}

/** The version the author published last, while it is still current and kept the steps it was made in. */
async function lastPublish(tx: DashAdapter, a: ByAuthor, dashboard: Row) {
	const n = Number(dashboard.current_version ?? 0);
	if (n < 2) return;
	const version = await tx.findOne({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: dashboard.id },
			{ field: "n", value: n },
			{ field: "author_id", value: a.author.id },
			{ field: "author_kind", value: a.author.kind ?? "user" },
		],
	});
	if (version === null || !Array.isArray(version.edits) || version.edits.length === 0) return;
	// The steps were written by `commit`, from commands the schema had checked.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return { n, steps: version.edits as ReturnType<typeof stepsOf> };
}

/**
 * Takes back steps of the version published last. The new draft starts from that version, as any
 * draft does, and holds one step: what the version would be without those steps.
 */
async function undoPublished(tx: DashAdapter, a: Undo & { published: number }) {
	const dashboard = await dashboardRow(tx, a.tenant, { id: a.id });
	const last = dashboard === null ? undefined : await lastPublish(tx, a, dashboard);
	if (dashboard === null || last?.n !== a.published) throw nothingToUndo();
	const before = await documentIn(tx, a.id, last.n - 1);
	const live = await documentIn(tx, a.id, last.n);
	const staying = last.steps.slice(0, Math.max(0, last.steps.length - (a.count ?? 1)));
	const wanted = rebuilt(
		before,
		staying.flatMap((step) => step.commands),
	);
	const commands = commandsBetween(live, wanted);
	const row = await openFresh(tx, { ...a, id: a.id, doc: live, version: last.n });
	const kept = await Promise.all(
		commands.map((body) => keptOf({ commandId: crypto.randomUUID(), body, revision: 1 })),
	);
	const at = now();
	const set = {
		spec: rebuilt(live, commands),
		revision: 1,
		...keptColumns(kept),
		next_seq: kept.length,
		updated_at: at,
	};
	await advanceDraft(tx, row, set);
	await writeCommands(tx, { draftId: row.id, commands: kept, first: 0, at });
	return { draft: draftOf({ ...row, ...set }), undone: commandsBetween(wanted, live) };
}

/**
 * Takes the author's last steps back, their commands returned so a client can apply them again as
 * Redo. The draft's revision moves on, as for any edit.
 */
export function undo(
	db: DashAdapter,
	a: Undo,
): Promise<{ draft: Draft; undone: readonly CommandBody[] }> {
	const { published } = a;
	return inTransaction(db, (tx) =>
		published === undefined ? undoInDraft(tx, a) : undoPublished(tx, { ...a, published }),
	);
}

/** A step as a client reads it: who made it only when that is not the draft's author. */
const shown = (steps: ReturnType<typeof stepsOf>): EditStep[] =>
	steps.map(({ commands, by }) => ({
		commands,
		...(by === undefined ? {} : { by: { id: by, kind: "agent" as const } }),
	}));

/** The steps Undo can take back, oldest first: the open draft's, else the last publish's. */
export function editSteps(db: DashAdapter, a: ByAuthor): Promise<EditSteps> {
	return inTransaction(db, async (tx) => {
		const dashboard = await dashboardRow(tx, a.tenant, { id: a.id });
		if (dashboard === null) return { steps: [] };
		const row = await draftRow(tx, a.id, a.author);
		if (row?.state === "open")
			return {
				steps: shown(stepsOf(await keptCommands(tx, row.id))),
				// Of the row alone, so a draft whose document cannot be read can still be discarded.
				draft: { generation: Number(row.generation), revision: Number(row.revision) },
			};
		const last = await lastPublish(tx, a, dashboard);
		return last === undefined ? { steps: [] } : { steps: shown(last.steps), published: last.n };
	});
}
