import {
	type Change,
	type CommandBody,
	canonical,
	type Doc,
	type Draft,
	diffDocs,
	markShifted,
	type Preview,
	placementOf,
	type Row,
} from "@derive-to/dashboards-core";
import { sha256 } from "../cache";
import { HttpError } from "../http";
import { type Kept, keptColumns, keptCommands, rewriteCommands } from "./commands";
import { type Edits, publishedParts, refusalsOf, replayForReview } from "./conflicts";
import {
	advanceDraft,
	authorIn,
	dashboardRow,
	documentDates,
	documentOf,
	draftDocs,
	draftOf,
	draftRow,
	expectRevision,
	headDoc,
	inTransaction,
	namedOf,
	now,
	openDraft,
	type StoreContext,
	type StoreInput,
	versionRow,
} from "./rows";

export function requiredMerge(head: Doc, edits: Edits, version: number) {
	const merged = replayForReview(head, edits);
	const refused = merged.outcomes.flatMap((o) => (o.applied ? [] : [o.issue]));
	const [issue] = refused;
	if (issue !== undefined)
		throw new HttpError(
			409,
			"REPLAY_REFUSED",
			`${String(refused.length)} of your changes no longer apply to version ${String(version)}: ${issue.message}`,
			{ issues: refused },
		);
	return merged.doc;
}

/** Who published a version and when. */
async function publisher(tx: StoreContext, dashboardId: unknown, n: number) {
	const v = await versionRow(tx, dashboardId, n);
	const author = v === null ? undefined : authorIn(v, "author");
	return v === null
		? null
		: { ...(author === undefined ? {} : { author }), at: String(v.created_at) };
}

/** Older drafts kept their entire original document. New ones keep just the changed fields. */
function changedParts(tx: StoreContext, row: Row, base: Doc, since: readonly Change[]) {
	const prior = row.origin_spec;
	if (prior === null || prior === undefined) return publishedParts(since);
	if (Array.isArray(prior)) return publishedParts(since, prior);
	const origin = documentOf(prior, `draft of "${String(row.dashboard_id)}"`, tx);
	return publishedParts([...diffDocs(origin, base), ...since]);
}

/** What publishing this draft row now would do, on the dashboard's current version. */
async function previewOf(tx: StoreContext, row: Row, dashboard: Row): Promise<Preview> {
	const { base, doc } = draftDocs(tx, row);
	const baseVersion = Number(row.base_version);
	const generation = Number(row.generation);
	const revision = Number(row.revision);
	const head = await headDoc(tx, dashboard);
	// The widgets the draft names are on its row: with nothing published since, no command is read.
	const named = namedOf(row);
	if (head.version === baseVersion || head.doc === undefined) {
		const changes = markShifted(diffDocs(head.doc ?? base, doc), named);
		const past = changedParts(tx, row, base, []);
		const both =
			head.doc && past.size > 0
				? replayForReview(
						head.doc,
						{ base, commands: await keptCommands(tx, row.id), model: tx.model },
						past,
					).overlaps
				: [];
		const by = both.length === 0 ? null : await publisher(tx, dashboard.id, head.version);
		return {
			head: head.version,
			generation,
			revision,
			base: baseVersion,
			doc,
			changes,
			since: [],
			refused: [],
			overlaps: both,
			...(by === null ? {} : { publishedBy: by }),
		};
	}
	const kept = await keptCommands(tx, row.id);
	const since = diffDocs(base, head.doc);
	const theirs = changedParts(tx, row, base, since);
	const merged = replayForReview(head.doc, { base, commands: kept, model: tx.model }, theirs);
	const result = documentDates(merged.doc, tx.omitDateRange);
	const by = await publisher(tx, dashboard.id, head.version);
	return {
		head: head.version,
		generation,
		revision,
		base: baseVersion,
		doc: result,
		changes: markShifted(diffDocs(head.doc, result), named),
		since,
		// Named as it was when the draft started: the name both sides last agreed on.
		refused: refusalsOf(kept, merged, [base, doc]),
		overlaps: merged.overlaps,
		...(by === null ? {} : { publishedBy: by }),
	};
}

/** Refuses to drop a change the draft does not have, so a typo is not silently ignored. */
function refuseUnknownDrops(drop: readonly string[], kept: readonly Kept[]): void {
	const unknown = drop.filter((id) => !kept.some((k) => k.commandId === id));
	if (unknown.length > 0)
		throw new HttpError(
			400,
			"EDIT_REFUSED",
			`The draft has no change ${unknown.map((id) => `"${id}"`).join(", ")} to drop. The preview names each change by its commandId.`,
		);
}

/** The draft's document, or what publishing it would make now; null without an open draft. */
export function draftDocument(
	store: StoreContext,
	a: StoreInput<"draftDocument">,
): Promise<Doc | null> {
	return inTransaction(store, async (tx) => {
		const dashboard = await dashboardRow(tx, a.tenant, { id: a.id });
		const row = dashboard === null ? null : await draftRow(tx, a.id, a.author);
		if (dashboard === null || row === null || row.state !== "open") return null;
		const { base, doc } = draftDocs(tx, row);
		if (a.as === "draft") return doc;
		const head = await headDoc(tx, dashboard);
		if (head.version === Number(row.base_version) || head.doc === undefined) return doc;
		const merged = replayForReview(head.doc, {
			base,
			commands: await keptCommands(tx, row.id),
			model: tx.model,
		});
		return documentDates(merged.doc, tx.omitDateRange);
	});
}

/** What publishing the author's draft would do now, without writing anything. */
export function preview(store: StoreContext, a: StoreInput<"preview">): Promise<Preview> {
	return inTransaction(store, async (tx) => {
		const { row, dashboard } = await openDraft(tx, a);
		return previewOf(tx, row, dashboard);
	});
}

/** Refuses a review made on another version than the current one: the person reviews again. */
export function expectHead(head: number, expected: number): void {
	if (head === expected) return;
	const why =
		expected > head
			? `There is no version ${String(expected)}; the current version is ${String(head)}.`
			: `Someone published version ${String(head)} while you were reviewing.`;
	throw new HttpError(409, "HEAD_MOVED", `${why} Review the result on top of it.`);
}

/** Restore the widget before any edits. Each revision, including Undo, then has its own effect. */
async function putBack(
	{ base: source, doc: draft }: ReturnType<typeof draftDocs>,
	head: Doc,
	widgetId: string,
	revision: number,
): Promise<Kept> {
	const widget = source.widgets[widgetId];
	const place = placementOf(source, widgetId);
	const firstTab = head.tabs[0];
	if (!widget || !draft.widgets[widgetId] || !firstTab)
		throw new HttpError(
			400,
			"EDIT_REFUSED",
			`Your draft has no widget "${widgetId}" to put back; drop the change instead.`,
		);
	const tab = head.tabs.some((t) => t.id === place?.tab)
		? (place?.tab ?? firstTab.id)
		: firstTab.id;
	const at = place?.at ?? { x: 0, y: 0, w: 6, h: 4 };
	const body: CommandBody = { type: "widget.add", tab, id: widgetId, widget, at };
	const commandId = crypto.randomUUID();
	return { commandId, body, revision, digest: await sha256(canonical(body)) };
}

/** What a rebase is asked: the draft as its author last saw it, the version to move onto, and each decision. */
type Rebase = StoreInput<"rebase">;

/**
 * A rebase worked out, nothing written: the author's open draft at the revision named, the
 * current version `head`, and the draft's commands as they would stand on it (the `drop`
 * commands left out, the `restore` widgets put back as the draft has them, every other command
 * replayed). All must apply, or it is refused.
 */
async function rebasing(tx: StoreContext, a: Rebase) {
	const { row, dashboard } = await openDraft(tx, a);
	expectRevision(row, a.expectedRevision);
	const head = await headDoc(tx, dashboard);
	expectHead(head.version, a.head);
	const kept = await keptCommands(tx, row.id);
	const onto = head.doc;
	if (onto === undefined)
		throw new HttpError(
			400,
			"EDIT_REFUSED",
			"Nothing has been published yet, so there is nothing to move the draft onto.",
		);
	refuseUnknownDrops(a.drop, kept);
	// Put-backs join the draft's first edit, so undoing every edit takes them away too.
	const first = Math.min(Number(row.revision) + 1, ...kept.map((k) => k.revision));
	const initial = draftDocs(tx, row);
	const { base } = initial;
	const restored = await Promise.all(a.restore.map((w) => putBack(initial, onto, w, first)));
	const commands = [...restored, ...kept];
	const doc = requiredMerge(onto, { base, commands, model: tx.model, drop: a.drop }, head.version);
	const next = commands.filter((k) => !a.drop.includes(k.commandId));
	return { row, head, onto, base, next, doc };
}

/**
 * What a rebase would leave, without writing anything: the draft's document on `head`, the
 * document of `head` itself, and the generation of the draft it was worked out for. For whoever
 * must judge the result before it is written: a rebase then sent with the same revision, head
 * and generation leaves exactly this document, or is refused because the draft or the head
 * moved in between.
 */
export function rebased(store: StoreContext, a: Rebase) {
	return inTransaction(store, async (tx) => {
		const { row, onto, doc, next } = await rebasing(tx, a);
		return {
			generation: Number(row.generation),
			doc: documentDates(doc, tx.omitDateRange),
			onto,
			restored: next.flatMap(({ body, commandId }) =>
				(body.type === "widget.add" || body.type === "widget.setQuery") &&
				a.restore.includes(body.id)
					? [{ commandId, ...body }]
					: [],
			),
		};
	});
}

/**
 * Moves the author's draft onto the current version `head`, deciding each change that no
 * longer applies: the `drop` commands are left out, the `restore` widgets return to their
 * starting state, and every other command replays on `head`. All must apply, or nothing changes. After
 * it, the draft starts from `head`, so its review and its publish show the same thing.
 */
export function rebase(store: StoreContext, a: Rebase): Promise<Draft> {
	return inTransaction(store, async (tx) => {
		const { row, head, onto, base, next, doc } = await rebasing(tx, a);
		const parts = changedParts(tx, row, base, diffDocs(base, onto));
		const set = {
			spec: doc,
			base_spec: onto,
			base_version: head.version,
			origin_version: row.origin_version ?? Number(row.base_version),
			origin_spec: Array.from(parts, ([id, changed]) => [id, ...changed]),
			revision: Number(row.revision) + 1,
			...keptColumns(next),
			// The commands are written again from the first sequence number.
			next_seq: next.length,
			updated_at: now(),
		};
		await advanceDraft(tx, row, set);
		await rewriteCommands(tx, row.id, next);
		return draftOf(tx, { ...row, ...set });
	});
}
