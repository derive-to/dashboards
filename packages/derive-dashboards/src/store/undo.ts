import { type Author, reduceAll, type Tenant } from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { keptColumns, keptCommands } from "./commands";
import type { StoreContext } from "./rows";
import {
	advanceDraft,
	draftDocs,
	draftOf,
	expectRevision,
	inTransaction,
	now,
	openDraft,
} from "./rows";

/**
 * Steps the author's draft back by its last edit: the draft is the document it started from
 * with its commands applied, so it is rebuilt without that edit's commands. They come back,
 * so a client can apply them again as Redo. The draft's revision moves on, as for any edit.
 */
export function undo(
	store: StoreContext,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		expectedGeneration?: number;
		expectedRevision: number;
	},
) {
	return inTransaction(store, async (tx) => {
		const { row } = await openDraft(tx, a);
		expectRevision(row, a.expectedRevision);
		const { base } = draftDocs(tx, row);
		const kept = await keptCommands(tx, row.id);
		if (kept.length === 0)
			throw new HttpError(409, "NOTHING_TO_UNDO", "The draft has no edits left to undo.");
		const last = Math.max(...kept.map((k) => k.revision));
		const remaining = kept.filter((k) => k.revision !== last);
		// The same commands on the same document applied before, in this order, so they apply again.
		const outcome = reduceAll(
			base,
			remaining.map((k) => k.body),
		);
		if (!outcome.ok)
			throw new HttpError(409, "EDIT_REFUSED", outcome.issue.message, {
				issues: [outcome.issue],
			});
		const revision = Number(row.revision) + 1;
		const set = { spec: outcome.doc, revision, ...keptColumns(remaining), updated_at: now() };
		await advanceDraft(tx, row, set);
		await tx.db.deleteMany({
			table: "dd_dashboard_draft_command",
			where: [
				{ field: "draft_id", value: row.id },
				{ field: "revision", value: last },
			],
		});
		return {
			draft: draftOf(tx, { ...row, ...set }),
			undone: kept.filter((k) => k.revision === last).map((k) => k.body),
		};
	});
}
