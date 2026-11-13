import {
	type CommandBody,
	commandWidget,
	type DashAdapter,
	type Draft,
	type Recorded,
	type Row,
} from "@derive-dashboards/core";
import { draftOf, now } from "./rows";

/** A draft's commands as it keeps them: each with the edit (revision) it came in. */

export type Kept = Recorded & { revision: number; digest: string };

/** The draft's commands in the order they were applied. */
export async function keptCommands(tx: DashAdapter, draftId: unknown): Promise<Kept[]> {
	const rows = await tx.findMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draftId }],
		orderBy: [{ field: "seq", direction: "asc" }],
	});
	return rows.map((r) => ({
		commandId: String(r["command_id"]),
		// The bodies were checked by the command schema when they were applied.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		body: r["body"] as CommandBody,
		revision: Number(r["revision"]),
		digest: String(r["digest"]),
	}));
}

/** A draft row as the client reads it; the row carries its undo steps. */
export function loadDraft(row: Row): Draft {
	return draftOf(row);
}

/** Replaces a draft's kept commands with these, in order. */
export async function rewriteCommands(
	tx: DashAdapter,
	draftId: unknown,
	kept: readonly Kept[],
): Promise<void> {
	await tx.deleteMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draftId }],
	});
	const at = now();
	for (const [seq, k] of kept.entries()) {
		// oxlint-disable-next-line no-await-in-loop -- one transaction, one statement at a time
		await tx.create({
			table: "dd_dashboard_draft_command",
			data: {
				draft_id: draftId,
				command_id: k.commandId,
				digest: k.digest,
				body: k.body,
				revision: k.revision,
				seq,
				created_at: at,
			},
		});
	}
}

/** How many edits Undo can step back through: one per revision that applied commands. */
const stepsIn = (kept: readonly Kept[]) => new Set(kept.map((k) => k.revision)).size;

/** The widgets a draft's commands name, so a move of any other is read as room made. */
export const namedBy = (kept: readonly Recorded[]) =>
	new Set(kept.flatMap((k) => commandWidget(k.body) ?? []));

/** The draft row's columns that sum up its kept commands, for a write that has them all. */
export const keptColumns = (kept: readonly Kept[]) => ({
	steps: stepsIn(kept),
	named: [...namedBy(kept)].toSorted(),
});
