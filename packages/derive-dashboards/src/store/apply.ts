import {
	bindDisplay,
	type Command,
	type CommandBody,
	type CommandId,
	canonical,
	type Draft,
	editedDisplayIssues,
	type Model,
	type Row,
	reduceAll,
} from "@derive-to/dashboards-core";
import { sha256 } from "../cache";
import { HttpError } from "../http";
import { writeCommands } from "./commands";
import {
	advanceDraft,
	draftOf,
	draftSpec,
	expectRevision,
	inTransaction,
	namedOf,
	now,
	openDraft,
	type StoreContext,
	type StoreInput,
} from "./rows";

/** Applying edits to a draft: each batch all or nothing, each command once. */

const bodyOf = ({ commandId: _id, ...body }: Command): CommandBody => body;
const digestOf = (command: Command) => sha256(canonical(bodyOf(command)));

/**
 * Commands this draft already applied, found in one read: by id, a retry with the same body is
 * acknowledged; the same id with another body is refused.
 */
async function newCommands(
	tx: StoreContext,
	draftId: unknown,
	commands: readonly Command[],
): Promise<{ fresh: Command[]; acknowledged: CommandId[] }> {
	// Only this batch's ids: an edit reads none of the draft's other commands.
	const seen = await tx.db.findMany({
		table: "dd_dashboard_draft_command",
		where: [
			{ field: "draft_id", value: draftId },
			{ field: "command_id", op: "in", value: commands.map((c) => c.commandId) },
		],
	});
	const digests = new Map(seen.map((r) => [String(r.command_id), String(r.digest)]));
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
function summed(row: Row, fresh: readonly Command[]) {
	const moved = fresh.flatMap((c) => {
		const body = bodyOf(c);
		return body.type === "widget.move" ? [body.id] : [];
	});
	const named = new Set([...namedOf(row), ...moved]);
	return {
		steps: Number(row.steps) + 1,
		named: [...named].toSorted(),
		next_seq: Number(row.next_seq) + fresh.length,
	};
}

/**
 * Applies a batch of commands to the author's open draft, made against `expectedRevision`: all or
 * nothing, a refused command refuses the batch with its reason. The commands are kept, in
 * order, so a publish on top of someone else's version can replay them.
 */
export function applyDraft(
	store: StoreContext,
	a: StoreInput<"applyDraft">,
	model?: Model,
): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }> {
	return inTransaction(store, async (tx) => {
		const { row } = await openDraft(tx, a);
		const { fresh, acknowledged } = await newCommands(tx, row.id, a.commands);
		// A retry of a batch already applied is acknowledged whatever revision it names: the
		// client that lost the answer still holds the revision it sent the batch against.
		if (fresh.length === 0) return { draft: draftOf(tx, row), acknowledged };
		expectRevision(row, a.expectedRevision);
		const current = draftSpec(row);
		const outcome = reduceAll(
			current,
			fresh.map((c) => bodyOf(c)),
		);
		if (!outcome.ok)
			throw new HttpError(400, "EDIT_REFUSED", outcome.issue.message, {
				issues: [outcome.issue],
			});
		// Checked here, where an edit arrives, and not in the reducer: a draft's stored commands are
		// replayed through the reducer, and one accepted before options were typed must still replay.
		const wrong = editedDisplayIssues(current, outcome.doc, model);
		if (wrong[0] !== undefined)
			throw new HttpError(400, "EDIT_REFUSED", wrong[0].message, { issues: wrong });
		const revision = a.expectedRevision + 1;
		const at = now();
		const first = Number(row.next_seq);
		const widgets = { ...outcome.doc.widgets };
		const added = await Promise.all(
			fresh.map(async (c) => {
				const body = bodyOf(c);
				if (body.type === "widget.update" && body.display !== undefined) {
					const widget = widgets[body.id];
					if (widget?.display === body.display) {
						body.display = bindDisplay(widget);
						widgets[body.id] = { ...widget, display: body.display };
					}
				}
				return { commandId: c.commandId, body, revision, digest: await digestOf(c) };
			}),
		);
		const set = {
			spec: { ...outcome.doc, widgets },
			revision,
			...summed(row, fresh),
			updated_at: at,
		};
		await advanceDraft(tx, row, set);
		await writeCommands(tx, { draftId: row.id, commands: added, first, at });
		const draft = draftOf(tx, { ...row, ...set });
		return { draft, acknowledged };
	});
}
