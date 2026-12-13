import {
	type Change,
	type Doc,
	type OverlapPart,
	type Preview,
	type Refusal,
	replay,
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

function publishedParts(changes: readonly Change[]) {
	const parts = new Map<string, Set<OverlapPart>>();
	for (const change of changes) {
		if (!("widget" in change)) continue;
		const set = parts.get(change.widget) ?? new Set<OverlapPart>();
		for (const part of touched(change)) set.add(part);
		parts.set(change.widget, set);
	}
	return parts;
}

export function replayForReview(head: Doc, kept: readonly Kept[], published?: readonly Change[]) {
	if (published === undefined) return { ...replay(head, kept), overlaps: [] };
	const theirs = publishedParts(published);
	const merged = replay(head, kept, new Set(theirs.keys()));
	const overlaps = merged.outcomes.flatMap((outcome): Preview["overlaps"] => {
		if (!outcome.applied) return [];
		return (outcome.changes ?? []).flatMap((change) => {
			if (!("widget" in change)) return [];
			const id = change.widget;
			const also = theirs.get(id);
			if (also === undefined) return [];
			const parts = touched(change).filter((part) => part === "removed" || also.has(part));
			if (parts.length === 0) return [];
			const title = head.widgets[id]?.title ?? id;
			return [{ commandId: outcome.commandId, widget: { id, title }, parts }];
		});
	});
	return { ...merged, overlaps };
}
