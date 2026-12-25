import {
	type Change,
	type CommandBody,
	commandWidget,
	type Doc,
	type OverlapPart,
	type Preview,
	type Refusal,
	reduceAll,
	type replay,
	widgetDiff,
} from "@derive-to/dashboards-core";
import type { Kept } from "./commands";

/** What a review says about a draft replayed on a newer version: what no longer applies, and what both changed. */

/** The changes that no longer apply, each with its reason and the widget it needs by its title. */
export function refusalsOf(
	kept: readonly Kept[],
	merged: ReturnType<typeof replay>,
	titles: Doc[],
) {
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

/** What changes touched, as "widget part": each part of it edited, its place, or all of it. */
const touchedBy = (changes: readonly Change[]) =>
	changes.flatMap((c) => {
		if (c.kind === "widget.edited") return c.parts.map((part) => `${c.widget} ${part}`);
		if (c.kind === "widget.moved") return [`${c.widget} place`];
		return c.kind === "widget.removed" ? [`${c.widget} removed`] : [];
	});

/** The parts of a widget a change of the person's touched that the newer version's changes did too. */
function shared(
	mine: readonly string[],
	theirs: ReadonlySet<string>,
	widget: string,
): OverlapPart[] {
	const parts = mine.flatMap((t): OverlapPart[] => {
		const part = t.slice(widget.length + 1);
		if (part === "removed")
			return [...theirs].some((x) => x.startsWith(`${widget} `)) ? ["removed"] : [];
		return theirs.has(t) && isOverlapPart(part) ? [part] : [];
	});
	return [...new Set(parts)];
}

const OVERLAP_PARTS: ReadonlySet<string> = new Set([
	"title",
	"kind",
	"description",
	"display",
	"query",
	"place",
	"removed",
]);
const isOverlapPart = (part: string): part is OverlapPart => OVERLAP_PARTS.has(part);

/**
 * The widgets a removed tab took with it that the newer version added, moved or edited: the
 * person who removed the tab never saw them so.
 */
const takenWith = (body: CommandBody, before: Doc, after: Doc, since: readonly Change[]) => {
	if (body.type !== "tab.remove") return [];
	const news = new Set(since.flatMap((c) => ("widget" in c ? [c.widget] : [])));
	return Object.keys(before.widgets).filter((id) => news.has(id) && !(id in after.widgets));
};

/**
 * The person's applied changes to a part of a widget (its title, kind, display, query or
 * place) that someone else changed since the draft started, or that remove a widget they
 * changed, or a tab they put one on: nothing refuses them, so without this the other person's edit would go quietly.
 * Each change is read by what it did to its own widget on top of the newer version, so a
 * change to another part of the same widget does not count.
 */
export function overlapsOf(
	kept: readonly Kept[],
	merged: ReturnType<typeof replay>,
	since: readonly Change[],
	head: Doc,
): Preview["overlaps"] {
	const theirs = new Set(touchedBy(since));
	if (since.length === 0) return [];
	let current = head;
	return kept.flatMap((k, i): Preview["overlaps"][number][] => {
		const widget = commandWidget(k.body);
		const step = merged.outcomes[i]?.applied === true ? reduceAll(current, [k.body]) : undefined;
		if (step === undefined || !step.ok) return [];
		const before = current;
		current = step.doc;
		if (widget === undefined)
			return takenWith(k.body, before, step.doc, since).map((id) => ({
				commandId: k.commandId,
				widget: { id, title: head.widgets[id]?.title ?? id },
				parts: ["removed"],
			}));
		const parts = shared(touchedBy(widgetDiff(before, step.doc, widget)), theirs, widget);
		if (parts.length === 0) return [];
		const title = head.widgets[widget]?.title ?? widget;
		return [{ commandId: k.commandId, widget: { id: widget, title }, parts }];
	});
}
