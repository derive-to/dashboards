import {
	type Author,
	type Command,
	type CommandBody,
	type CommandId,
	canonical,
	commandWidget,
	type DashAdapter,
	type Draft,
	type Row,
	reduceAll,
	type Tenant,
} from "@derive-dashboards/core";
import { sha256 } from "../cache";
import { HttpError } from "../http";
import type { Kept } from "./commands";
import {
	advanceDraft,
	draftOf,
	expectRevision,
	inTransaction,
	namedOf,
	now,
	openDraft,
} from "./rows";

/** Applying edits to a draft: each batch all or nothing, each command once. */

const bodyOf = ({ commandId: _id, ...body }: Command): CommandBody => body;
const digestOf = (command: Command) => sha256(canonical(bodyOf(command)));

/**
 * Commands this draft already applied, found in one read: by id, a retry with the same body is
 * acknowledged; the same id with another body is refused.
 */
async function newCommands(
	tx: DashAdapter,
	draftId: unknown,
	commands: readonly Command[],
): Promise<{ fresh: Command[]; acknowledged: CommandId[] }> {
	// Only this batch's ids: an edit reads none of the draft's other commands.
	const seen = await tx.findMany({
		table: "dd_dashboard_draft_command",
		where: [
			{ field: "draft_id", value: draftId },
			{ field: "command_id", op: "in", value: commands.map((c) => c.commandId) },
		],
	});
	const digests = new Map(seen.map((r) => [String(r["command_id"]), String(r["digest"])]));
	const fresh: Command[] = [];
	const acknowledged: CommandId[] = [];
	for (const command of commands) {
		const stored = digests.get(command.commandId);
		// oxlint-disable-next-line no-await-in-loop -- a digest is a hash of this one command
		const same = stored !== undefined && stored === (await digestOf(command));
		if (stored === undefined) fresh.push(command);
		else if (same) acknowledged.push(command.commandId);
		else
			throw new HttpError(
				409,
				"DUPLICATE_COMMAND_ID",
				`The command id "${command.commandId}" was used for another edit.`,
			);
	}
	return { fresh, acknowledged };
}

/** The draft row's summary after one more edit: a step more, the widgets it names, the next sequence. */
function summed(row: Row, current: Draft, fresh: readonly Command[]) {
	const named = new Set([...namedOf(row), ...fresh.flatMap((c) => commandWidget(bodyOf(c)) ?? [])]);
	return {
		steps: current.steps + 1,
		named: [...named].toSorted(),
		next_seq: Number(row["next_seq"]) + fresh.length,
	};
}

/** Keeps a batch's commands after the draft's, in order. */
async function keep(
	tx: DashAdapter,
	a: { draftId: unknown; added: readonly Kept[]; first: number; at: string },
) {
	const { draftId, added, first, at } = a;
	for (const [i, k] of added.entries()) {
		// oxlint-disable-next-line no-await-in-loop -- one transaction, one statement at a time
		await tx.create({
			table: "dd_dashboard_draft_command",
			data: {
				draft_id: draftId,
				command_id: k.commandId,
				digest: k.digest,
				body: k.body,
				revision: k.revision,
				seq: first + i,
				created_at: at,
			},
		});
	}
}

/**
 * Applies a batch of commands to the author's open draft, made against `expectedRevision`: all or
 * nothing, a refused command refuses the batch with its reason. The commands are kept, in
 * order, so a publish on top of someone else's version can replay them.
 */
export function applyDraft(
	db: DashAdapter,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		expectedRevision: number;
		commands: readonly Command[];
	},
): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }> {
	return inTransaction(db, async (tx) => {
		const { row } = await openDraft(tx, a);
		const { fresh, acknowledged } = await newCommands(tx, row["id"], a.commands);
		const current = draftOf(row);
		// A retry of a batch already applied is acknowledged whatever revision it names: the
		// client that lost the answer still holds the revision it sent the batch against.
		if (fresh.length === 0) return { draft: current, acknowledged };
		expectRevision(row, a.expectedRevision);
		const outcome = reduceAll(
			current.doc,
			fresh.map((c) => bodyOf(c)),
		);
		if (!outcome.ok)
			throw new HttpError(400, "EDIT_REFUSED", outcome.issue.message, {
				issues: [outcome.issue],
			});
		const revision = current.revision + 1;
		const at = now();
		const first = Number(row["next_seq"]);
		const set = { spec: outcome.doc, revision, ...summed(row, current, fresh), updated_at: at };
		await advanceDraft(tx, row, set);
		const added = await Promise.all(
			fresh.map(async (c) => ({
				commandId: c.commandId,
				body: bodyOf(c),
				revision,
				digest: await digestOf(c),
			})),
		);
		await keep(tx, { draftId: row["id"], added, first, at });
		const draft = draftOf({ ...row, ...set });
		return { draft, acknowledged };
	});
}
