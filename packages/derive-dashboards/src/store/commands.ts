import type { CommandBody, Recorded } from "@derive-to/dashboards-core";
import type { StoreContext } from "./rows";
import { now } from "./rows";

/** A draft's commands as it keeps them: each with the edit (revision) it came in. */

export type Kept = Recorded & { revision: number; digest: string };

/** The draft's commands in the order they were applied. */
export async function keptCommands(tx: StoreContext, draftId: unknown): Promise<Kept[]> {
	const rows = await tx.db.findMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draftId }],
		orderBy: [{ field: "seq", direction: "asc" }],
	});
	return rows.map((r) => ({
		commandId: String(r.command_id),
		// The bodies were checked by the command schema when they were applied.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		body: r.body as CommandBody,
		revision: Number(r.revision),
		digest: String(r.digest),
	}));
}

/** A draft's commands as rows, numbered from `first`; written in one statement where the store can. */
export async function writeCommands(
	tx: StoreContext,
	a: { draftId: unknown; commands: readonly Kept[]; first: number; at: string },
): Promise<void> {
	const rows = a.commands.map((k, i) => ({
		draft_id: a.draftId,
		command_id: k.commandId,
		digest: k.digest,
		body: k.body,
		revision: k.revision,
		seq: a.first + i,
		created_at: a.at,
	}));
	if (rows.length === 0) return;
	if (tx.db.createMany !== undefined) {
		await tx.db.createMany({ table: "dd_dashboard_draft_command", rows });
		return;
	}
	// oxlint-disable-next-line no-await-in-loop -- a store without createMany, one row at a time
	for (const data of rows) await tx.db.create({ table: "dd_dashboard_draft_command", data });
}

/** Replaces a draft's kept commands with these, in order. */
export async function rewriteCommands(
	tx: StoreContext,
	draftId: unknown,
	kept: readonly Kept[],
): Promise<void> {
	await tx.db.deleteMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draftId }],
	});
	await writeCommands(tx, { draftId, commands: kept, first: 0, at: now() });
}

/** How many edits Undo can step back through: one per revision that applied commands. */
const stepsIn = (kept: readonly Kept[]) => new Set(kept.map((k) => k.revision)).size;

/**
 * The widgets a draft's commands move, so a move of any other is read as room made: a title
 * edit names a widget, but a push from another tile's resize is still not its own move.
 */
const namedBy = (kept: readonly Recorded[]) =>
	new Set(kept.flatMap((k) => (k.body.type === "widget.move" ? [k.body.id] : [])));

/** The draft row's columns that sum up its kept commands, for a write that has them all. */
export const keptColumns = (kept: readonly Kept[]) => ({
	steps: stepsIn(kept),
	named: [...namedBy(kept)].toSorted(),
});
