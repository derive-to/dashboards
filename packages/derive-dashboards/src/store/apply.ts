import {
	type Author,
	type Command,
	type CommandBody,
	type CommandId,
	canonical,
	type DashAdapter,
	type Draft,
	editedDisplayIssues,
	editedKindIssues,
	type Row,
	reduceAll,
	type Tenant,
} from "@derive-to/dashboards-core";
import { sha256 } from "../cache";
import { HttpError } from "../http";
import { keptOf, lastCommand, movedBy, writeCommands } from "./commands";
import {
	advanceDraft,
	draftOf,
	expectRevision,
	inTransaction,
	namedOf,
	now,
	openDraft,
} from "./rows";
import { KIT, type StoreRules } from "./rules";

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

/** The draft row's summary after one more edit: a step more unless it joins the last, the widgets it names, the next sequence. */
function summed(row: Row, at: { current: Draft; joins: boolean }, fresh: readonly Command[]) {
	const moved = fresh.flatMap((c) => {
		const body = bodyOf(c);
		return movedBy(body);
	});
	const named = new Set([...namedOf(row), ...moved]);
	return {
		steps: at.current.steps + (at.joins ? 0 : 1),
		named: [...named].toSorted(),
		next_seq: Number(row.next_seq) + fresh.length,
	};
}

/** The widget and the name of the step every command of a batch continues; none when they do not. */
function namedStep(commands: readonly CommandBody[]) {
	const [first] = commands;
	if (first?.type !== "widget.update" || first.step === undefined) return;
	const { id, step } = first;
	const all = commands.every((c) => c.type === "widget.update" && c.id === id && c.step === step);
	return all ? { id, step } : undefined;
}

/**
 * The step a batch continues: the last one, when it named itself the same on the same widget and
 * the same person made it. Typing sends an edit at each pause, and is one step to Undo.
 */
async function joinedStep(
	tx: DashAdapter,
	draftId: unknown,
	{ fresh, by }: { fresh: readonly Command[]; by: string | undefined },
): Promise<number | undefined> {
	const named = namedStep(fresh.map((c) => bodyOf(c)));
	if (named === undefined) return undefined;
	const last = await lastCommand(tx, draftId);
	const before = last === undefined || last.by !== by ? undefined : namedStep([last.body]);
	return before?.id === named.id && before.step === named.step ? last?.revision : undefined;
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
		by?: Author;
		expectedRevision: number;
		expectedGeneration?: number;
		commands: readonly Command[];
	},
	{ model, kinds = KIT }: StoreRules = {},
): Promise<{ draft: Draft; acknowledged: readonly CommandId[] }> {
	return inTransaction(db, async (tx) => {
		const { row } = await openDraft(tx, a);
		const { fresh, acknowledged } = await newCommands(tx, row.id, a.commands);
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
		// Checked here, where an edit arrives, and not in the reducer: a draft's stored commands are
		// replayed through the reducer, and one accepted before options were typed must still replay.
		const wrong = [
			...editedKindIssues(current.doc, outcome.doc, kinds),
			...editedDisplayIssues(current.doc, outcome.doc, model),
		];
		if (wrong[0] !== undefined)
			throw new HttpError(400, "EDIT_REFUSED", wrong[0].message, { issues: wrong });
		const revision = current.revision + 1;
		const step = await joinedStep(tx, row.id, { fresh, by: a.by?.id });
		const at = now();
		const first = Number(row.next_seq);
		const set = {
			spec: outcome.doc,
			revision,
			...summed(row, { current, joins: step !== undefined }, fresh),
			updated_at: at,
		};
		await advanceDraft(tx, row, set);
		const added = await Promise.all(
			fresh.map((c) =>
				keptOf({
					commandId: c.commandId,
					body: bodyOf(c),
					revision: step ?? revision,
					...(a.by === undefined ? {} : { by: a.by.id }),
				}),
			),
		);
		await writeCommands(tx, { draftId: row.id, commands: added, first, at });
		const draft = draftOf({ ...row, ...set });
		return { draft, acknowledged };
	});
}
