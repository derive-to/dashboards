import {
	type Change,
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

function touched(change: Change): readonly OverlapPart[] {
	if (change.kind === "widget.edited") return change.parts;
	if (change.kind === "widget.moved") return ["place"];
	return change.kind === "widget.removed" ? ["removed"] : [];
}

/**
 * The person's applied changes to a part of a widget (its title, description, kind, display, query or
 * place) that someone else changed since the draft started, or that remove a widget they
 * changed: nothing refuses them, so without this the other person's edit would go quietly.
 * Each change is read by what it did to its own widget on top of the newer version, so a
 * change to another part of the same widget does not count.
 */
export function overlapsOf(
	kept: readonly Kept[],
	merged: ReturnType<typeof replay>,
	since: readonly Change[],
	head: Doc,
): Preview["overlaps"] {
	const theirs = new Map<string, Set<OverlapPart>>();
	for (const change of since) {
		if (!("widget" in change)) continue;
		for (const part of touched(change)) {
			const parts = theirs.get(change.widget) ?? new Set<OverlapPart>();
			parts.add(part);
			theirs.set(change.widget, parts);
		}
	}
	if (theirs.size === 0) return [];
	let current = head;
	return kept.flatMap((k, i) => {
		const widget = commandWidget(k.body);
		const step = merged.outcomes[i]?.applied === true ? reduceAll(current, [k.body]) : undefined;
		if (step === undefined || !step.ok) return [];
		const before = current;
		current = step.doc;
		if (widget === undefined) return [];
		const also = theirs.get(widget);
		if (also === undefined) return [];
		const parts = widgetDiff(before, step.doc, widget)
			.flatMap((change) => touched(change))
			.filter((part) => part === "removed" || also.has(part));
		if (parts.length === 0) return [];
		const title = head.widgets[widget]?.title ?? widget;
		return [{ commandId: k.commandId, widget: { id: widget, title }, parts }];
	});
}
