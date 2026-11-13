import {
	type Author,
	type Change,
	type CommandBody,
	canonical,
	commandWidget,
	type DashAdapter,
	type Doc,
	type Draft,
	diffDocs,
	type Preview,
	placementOf,
	type Refusal,
	type Row,
	reduceAll,
	replay,
	type Tenant,
} from "@derive-dashboards/core";
import { sha256 } from "../cache";
import { HttpError } from "../http";
import { type Kept, keptCommands, rewriteCommands, stepsIn } from "./commands";
import {
	advanceDraft,
	authorIn,
	baseDoc,
	draftDoc,
	draftOf,
	expectRevision,
	headDoc,
	inTransaction,
	now,
	openDraft,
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
		: { ...(author === undefined ? {} : { author }), at: String(v["created_at"]) };
}

/** The changes that no longer apply, each with its reason and the widget it needs by its title. */
function refusalsOf(kept: readonly Kept[], merged: ReturnType<typeof replay>, titles: Doc[]) {
	return merged.outcomes.flatMap((o, i): Refusal[] => {
		const k = kept[i];
		if (o.applied || k === undefined) return [];
		const title = titles.map((d) => d.widgets[o.widget ?? ""]?.title).find((t) => t !== undefined);
		return [
			{
				commandId: o.commandId,
				body: k.body,
				issue: { code: o.issue.code, message: o.issue.message },
				...(o.widget === undefined ? {} : { widget: { id: o.widget, title: title ?? o.widget } }),
			},
		];
	});
}

/** What changes touched, per widget: each part of it edited, its place, or all of it. */
const touchedBy = (changes: readonly Change[]) =>
	changes.flatMap((c) => {
		if (c.kind === "widget.edited") return c.parts.map((part) => `${c.widget} ${part}`);
		if (c.kind === "widget.moved") return [`${c.widget} place`];
		return c.kind === "widget.removed" ? [`${c.widget} *`] : [];
	});

/**
 * The person's applied changes to a part of a widget (its title, kind, display, query or
 * place) that someone else changed since the draft started, or that removes a widget they
 * changed: nothing refuses them, so without this the other person's edit would go quietly.
 * Each change is read by what it did on top of the newer version, so a change to another part
 * of the same widget does not count.
 */
function overlapsOf(
	kept: readonly Kept[],
	merged: ReturnType<typeof replay>,
	since: readonly Change[],
	head: Doc,
) {
	const theirs = new Set(touchedBy(since));
	if (theirs.size === 0) return [];
	let current = head;
	return kept.flatMap((k, i) => {
		const widget = commandWidget(k.body);
		const step = merged.outcomes[i]?.applied === true ? reduceAll(current, [k.body]) : undefined;
		if (step === undefined || !step.ok) return [];
		const mine = touchedBy(diffDocs(current, step.doc)).filter((t) =>
			t.startsWith(`${widget ?? ""} `),
		);
		current = step.doc;
		const hit = (t: string) =>
			t.endsWith(" *") ? [...theirs].some((x) => x.startsWith(t.slice(0, -1))) : theirs.has(t);
		if (widget === undefined || !mine.some((t) => hit(t))) return [];
		return [
			{
				commandId: k.commandId,
				widget: { id: widget, title: head.widgets[widget]?.title ?? widget },
			},
		];
	});
}

/** What publishing this draft row now would do, on the dashboard's current version. */
async function previewOf(tx: DashAdapter, row: Row, dashboard: Row): Promise<Preview> {
	const doc = draftDoc(row);
	const base = baseDoc(row);
	const baseVersion = Number(row["base_version"]);
	const revision = Number(row["revision"]);
	const head = await headDoc(tx, dashboard);
	if (head.version === baseVersion || head.doc === undefined) {
		const current = head.doc ?? base;
		const changes = diffDocs(current, doc);
		return {
			head: head.version,
			revision,
			base: baseVersion,
			doc,
			changes,
			since: [],
			refused: [],
			overlaps: [],
		};
	}
	const kept = await keptCommands(tx, row["id"]);
	const merged = replay(head.doc, kept);
	const since = diffDocs(base, head.doc);
	const by = await publisher(tx, dashboard["id"], head.version);
	return {
		head: head.version,
		revision,
		base: baseVersion,
		doc: merged.doc,
		changes: diffDocs(head.doc, merged.doc),
		since,
		refused: refusalsOf(kept, merged, [doc, base]),
		overlaps: overlapsOf(kept, merged, since, head.doc),
		...(by === null ? {} : { publishedBy: by }),
	};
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
async function putBack(row: Row, head: Doc, widgetId: string, revision: number): Promise<Kept> {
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
	const commandId = crypto.randomUUID();
	return { commandId, body, revision, digest: await sha256(canonical(body)) };
}

/**
 * Moves the author's draft onto the current version `head`, deciding each change that no
 * longer applies: the `drop` commands are left out, the `restore` widgets are put back as the
 * draft has them, and every other command replays on `head`. All must apply, or nothing changes. After
 * it, the draft starts from `head`, so its review and its publish show the same thing.
 */
export function rebase(
	db: DashAdapter,
	a: ByAuthor & {
		expectedRevision: number;
		head: number;
		drop: readonly string[];
		restore: readonly string[];
	},
): Promise<Draft> {
	return inTransaction(db, async (tx) => {
		const { row, dashboard } = await openDraft(tx, a);
		expectRevision(row, a.expectedRevision);
		const head = await headDoc(tx, dashboard);
		expectHead(head.version, a.head);
		const kept = await keptCommands(tx, row["id"]);
		const onto = head.doc;
		if (onto === undefined)
			throw new HttpError(
				400,
				"EDIT_REFUSED",
				"Nothing has been published yet, so there is nothing to move the draft onto.",
			);
		const unknown = a.drop.filter((id) => !kept.some((k) => k.commandId === id));
		if (unknown.length > 0)
			throw new HttpError(
				400,
				"EDIT_REFUSED",
				`The draft has no change ${unknown.map((id) => `"${id}"`).join(", ")} to drop. The preview names each change by its commandId.`,
			);
		// Put-backs join the draft's first edit, so undoing every edit takes them away too.
		const first = Math.min(Number(row["revision"]) + 1, ...kept.map((k) => k.revision));
		const restored = await Promise.all(a.restore.map((w) => putBack(row, onto, w, first)));
		const next = [...restored, ...kept.filter((k) => !a.drop.includes(k.commandId))];
		const outcome = reduceAll(
			onto,
			next.map((k) => k.body),
		);
		if (!outcome.ok)
			throw new HttpError(409, "REPLAY_REFUSED", outcome.issue.message, [outcome.issue]);
		const set = {
			spec: outcome.doc,
			base_spec: onto,
			base_version: head.version,
			revision: Number(row["revision"]) + 1,
			updated_at: now(),
		};
		await advanceDraft(tx, row, set);
		await rewriteCommands(tx, row["id"], next);
		return draftOf({ ...row, ...set }, stepsIn(next));
	});
}
