import {
	type At,
	type Author,
	type Clash,
	type CommandBody,
	clashesOf,
	type DashAdapter,
	type Doc,
	type Draft,
	diffDocs,
	markShifted,
	type Preview,
	placementOf,
	type Row,
	reduceAll,
	replay,
	type Tenant,
	takeTheirs,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { type Kept, keptColumns, keptCommands, keptOf, rewriteCommands } from "./commands";
import { overlapsOf, refusalsOf } from "./conflicts";
import {
	advanceDraft,
	authorIn,
	baseDoc,
	dashboardRow,
	draftDoc,
	draftOf,
	draftRow,
	expectRevision,
	headDoc,
	inTransaction,
	namedOf,
	now,
	openDraft,
	originDoc,
} from "./rows";

type ByAuthor = { tenant: Tenant; id: string; author: Author };

/** Who published a version and when. */
async function publisher(tx: DashAdapter, dashboardId: unknown, n: number) {
	const v = await tx.findOne({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: dashboardId },
			{ field: "n", value: n },
		],
	});
	const author = v === null ? undefined : authorIn(v, "author");
	return v === null
		? null
		: { ...(author === undefined ? {} : { author }), at: String(v.created_at) };
}

/**
 * Once review moved a draft onto a newer version, the person's changes to widgets that version
 * also changed, against where the draft first started: they stay in view until publish. A draft
 * never moved reads nothing for this.
 */
async function stillBoth(tx: DashAdapter, row: Row, head: Doc | undefined) {
	const origin = originDoc(row);
	if (origin === undefined || head === undefined) return [];
	const kept = await keptCommands(tx, row.id);
	return overlapsOf(kept, replay(head, kept), diffDocs(origin, head), head);
}

/** What publishing this draft row now would do, on the dashboard's current version. */
async function previewOf(tx: DashAdapter, row: Row, dashboard: Row): Promise<Preview> {
	const doc = draftDoc(row);
	const base = baseDoc(row);
	const baseVersion = Number(row.base_version);
	const generation = Number(row.generation);
	const revision = Number(row.revision);
	const head = await headDoc(tx, dashboard);
	// The widgets the draft names are on its row: with nothing published since, no command is read.
	const named = namedOf(row);
	if (head.version === baseVersion || head.doc === undefined) {
		const changes = markShifted(diffDocs(head.doc ?? base, doc), named);
		const both = await stillBoth(tx, row, head.doc);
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
			clashes: [],
			...(by === null ? {} : { publishedBy: by }),
		};
	}
	const kept = await keptCommands(tx, row.id);
	const merged = replay(head.doc, kept);
	const since = diffDocs(base, head.doc);
	const by = await publisher(tx, dashboard.id, head.version);
	return {
		head: head.version,
		generation,
		revision,
		base: baseVersion,
		doc: merged.doc,
		changes: markShifted(diffDocs(head.doc, merged.doc), named),
		since,
		// Named as it was when the draft started: the name both sides last agreed on.
		refused: refusalsOf(kept, merged, [base, doc]),
		// Since the draft first started: a decision that moved it hides no overlap left undecided.
		overlaps: overlapsOf(kept, merged, diffDocs(originDoc(row) ?? base, head.doc), head.doc),
		clashes: clashesOf(base, doc, head.doc),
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
	db: DashAdapter,
	a: ByAuthor & { as: "draft" | "merged" },
): Promise<Doc | null> {
	return inTransaction(db, async (tx) => {
		const dashboard = await dashboardRow(tx, a.tenant, { id: a.id });
		const row = dashboard === null ? null : await draftRow(tx, a.id, a.author);
		if (dashboard === null || row === null || row.state !== "open") return null;
		const doc = draftDoc(row);
		if (a.as === "draft") return doc;
		const head = await headDoc(tx, dashboard);
		if (head.version === Number(row.base_version) || head.doc === undefined) return doc;
		return replay(head.doc, await keptCommands(tx, row.id)).doc;
	});
}

/** What publishing the author's draft would do now, without writing anything. */
export function preview(db: DashAdapter, a: ByAuthor): Promise<Preview> {
	return inTransaction(db, async (tx) => {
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

/**
 * A widget put back as the person's draft has it, before the draft's own edits replay: those
 * edits are already in it, so replaying them changes nothing more. Only the draft's own
 * widgets come back, so the endpoint's check of them is a check of everything restored.
 */
function putBack(row: Row, head: Doc, widgetId: string, revision: number): Promise<Kept> {
	const source = draftDoc(row);
	const widget = source.widgets[widgetId];
	const place = placementOf(source, widgetId);
	const firstTab = head.tabs[0];
	if (widget === undefined || firstTab === undefined)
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
	return keptOf({ commandId: crypto.randomUUID(), body, revision });
}

/** What a rebase is asked: the draft as its author last saw it, the version to move onto, and each decision. */
type Rebase = ByAuthor & {
	expectedGeneration?: number;
	expectedRevision: number;
	head: number;
	drop: readonly string[];
	restore: readonly string[];
	theirs?: readonly At[];
};

const sameAt = (a: At, b: At) => a.length === b.length && a.every((key, i) => key === b[i]);

/** The clashes a person decided the other's way; one that is not there now is refused, never ignored. */
function picked(clashes: readonly Clash[], theirs: readonly At[]): Clash[] {
	return theirs.map((at) => {
		const clash = clashes.find((c) => sameAt(c.at, at));
		if (clash !== undefined) return clash;
		throw new HttpError(
			400,
			"EDIT_REFUSED",
			`Nothing clashes at "${at.join(".")}". The preview names each clash by its at.`,
		);
	});
}

/** The clashes decided the other's way as one last step, on top of the edits that replayed. */
function choices(row: Row, onto: Doc, at: { merged: Doc; theirs: readonly At[] }) {
	if (at.theirs.length === 0) return Promise.resolve([]);
	const clashes = clashesOf(baseDoc(row), draftDoc(row), onto);
	const revision = Number(row.revision) + 1;
	const commands = takeTheirs(at.merged, onto, picked(clashes, at.theirs));
	return Promise.all(
		commands.map((body) => keptOf({ commandId: crypto.randomUUID(), body, revision })),
	);
}

/**
 * A rebase worked out, nothing written: the author's open draft at the revision named, the
 * current version `head`, and the draft's commands as they would stand on it (the `drop`
 * commands left out, the `restore` widgets put back as the draft has them, every other command
 * replayed). All must apply, or it is refused.
 */
async function rebasing(tx: DashAdapter, a: Rebase) {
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
	const restored = await Promise.all(a.restore.map((w) => putBack(row, onto, w, first)));
	const next = [...restored, ...kept.filter((k) => !a.drop.includes(k.commandId))];
	const outcome = reduceAll(
		onto,
		next.map((k) => k.body),
	);
	if (!outcome.ok)
		throw new HttpError(409, "REPLAY_REFUSED", outcome.issue.message, {
			issues: [outcome.issue],
		});
	const chosen = await choices(row, onto, { merged: outcome.doc, theirs: a.theirs ?? [] });
	const decided = reduceAll(
		outcome.doc,
		chosen.map((k) => k.body),
	);
	const doc = decided.ok ? decided.doc : outcome.doc;
	return { row, head, onto, next: [...next, ...chosen], doc };
}

/**
 * What a rebase would leave, without writing anything: the draft's document on `head`, the
 * document of `head` itself, and the generation of the draft it was worked out for. For whoever
 * must judge the result before it is written: a rebase then sent with the same revision, head
 * and generation leaves exactly this document, or is refused because the draft or the head
 * moved in between.
 */
export function rebased(
	db: DashAdapter,
	a: Rebase,
): Promise<{ generation: number; doc: Doc; onto: Doc }> {
	return inTransaction(db, async (tx) => {
		const { row, onto, doc } = await rebasing(tx, a);
		return { generation: Number(row.generation), doc, onto };
	});
}

/**
 * Moves the author's draft onto the current version `head`, deciding each change that no
 * longer applies: the `drop` commands are left out, the `restore` widgets are put back as the
 * draft has them, and every other command replays on `head`. All must apply, or nothing changes. After
 * it, the draft starts from `head`, so its review and its publish show the same thing.
 */
export function rebase(db: DashAdapter, a: Rebase): Promise<Draft> {
	return inTransaction(db, async (tx) => {
		const { row, head, onto, next, doc } = await rebasing(tx, a);
		const set = {
			spec: doc,
			base_spec: onto,
			base_version: head.version,
			// Where the draft first started, kept through every move until it is published.
			origin_version: row.origin_version ?? Number(row.base_version),
			origin_spec: row.origin_spec ?? row.base_spec,
			revision: Number(row.revision) + 1,
			...keptColumns(next),
			// The commands are written again from the first sequence number.
			next_seq: next.length,
			updated_at: now(),
		};
		await advanceDraft(tx, row, set);
		await rewriteCommands(tx, row.id, next);
		return draftOf({ ...row, ...set });
	});
}
