import {
	type CommandBody,
	canonical,
	type DashAdapter,
	type Recorded,
	type Row,
} from "@derive-to/dashboards-core";
import { sha256 } from "../cache";
import { now } from "./rows";

/**
 * A draft's commands as it keeps them, each with the step it is part of (`revision`, the draft's
 * when the step began) and who made it when that is not the draft's author.
 */

export type Kept = Recorded & { revision: number; digest: string; by?: string };

/** A command as a draft keeps it, with the digest a retry of it is known by. */
export async function keptOf(command: Omit<Kept, "digest">): Promise<Kept> {
	return { ...command, digest: await sha256(canonical(command.body)) };
}

/** The draft's commands in the order they were applied. */
export async function keptCommands(tx: DashAdapter, draftId: unknown): Promise<Kept[]> {
	const rows = await tx.findMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draftId }],
		orderBy: [{ field: "seq", direction: "asc" }],
	});
	return rows.map((r) => keptRow(r));
}

function keptRow(r: Row): Kept {
	return {
		commandId: String(r.command_id),
		// The bodies were checked by the command schema when they were applied.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		body: r.body as CommandBody,
		revision: Number(r.revision),
		digest: String(r.digest),
		...(typeof r.by_id === "string" ? { by: r.by_id } : {}),
	};
}

/** The last command a draft keeps, by its sequence number; none when it keeps none. */
export async function lastCommand(tx: DashAdapter, draftId: unknown): Promise<Kept | undefined> {
	const [row] = await tx.findMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draftId }],
		orderBy: [{ field: "seq", direction: "desc" }],
		limit: 1,
	});
	return row === undefined ? undefined : keptRow(row);
}

/** A draft's commands as rows, numbered from `first`; written in one statement where the store can. */
export async function writeCommands(
	tx: DashAdapter,
	a: { draftId: unknown; commands: readonly Kept[]; first: number; at: string },
): Promise<void> {
	const rows = a.commands.map((k, i) => ({
		draft_id: a.draftId,
		command_id: k.commandId,
		digest: k.digest,
		body: k.body,
		revision: k.revision,
		seq: a.first + i,
		by_id: k.by ?? null,
		created_at: a.at,
	}));
	if (rows.length === 0) return;
	if (tx.createMany !== undefined) {
		await tx.createMany({ table: "dd_dashboard_draft_command", rows });
		return;
	}
	// oxlint-disable-next-line no-await-in-loop -- a store without createMany, one row at a time
	for (const data of rows) await tx.create({ table: "dd_dashboard_draft_command", data });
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
	await writeCommands(tx, { draftId, commands: kept, first: 0, at: now() });
}

/** How many edits Undo can step back through: one per revision that applied commands. */
const stepsIn = (kept: readonly Kept[]) => new Set(kept.map((k) => k.revision)).size;

/** The widgets one command puts somewhere itself. */
export function movedBy(body: CommandBody): string[] {
	if (body.type === "widget.move") return [body.id];
	return body.type === "tab.arrange" ? body.layout.map((item) => item.widget) : [];
}

/**
 * The widgets a draft's commands move, so a move of any other is read as room made: a title
 * edit names a widget, but a push from another tile's resize is still not its own move.
 */
const namedBy = (kept: readonly Recorded[]) => new Set(kept.flatMap((k) => movedBy(k.body)));

/** The draft row's columns that sum up its kept commands, for a write that has them all. */
export const keptColumns = (kept: readonly Kept[]) => ({
	steps: stepsIn(kept),
	named: [...namedBy(kept)].toSorted(),
});
