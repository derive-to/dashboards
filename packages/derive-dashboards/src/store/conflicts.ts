import {
	type Change,
	type Doc,
	editedDisplayIssues,
	type Model,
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

export function publishedParts(changes: readonly Change[], prior?: readonly unknown[]) {
	const parts = new Map<string, Set<string>>();
	for (const row of prior ?? []) {
		if (
			!Array.isArray(row) ||
			typeof row[0] !== "string" ||
			!row.every((field) => typeof field === "string")
		)
			throw new Error("Cannot read the changed fields of this draft.");
		parts.set(row[0], new Set(row.slice(1)));
	}
	for (const change of changes) {
		if (!("widget" in change)) continue;
		const set = parts.get(change.widget) ?? new Set<string>();
		for (const part of touched(change)) set.add(part);
		parts.set(change.widget, set);
	}
	return parts;
}

function selectionOf({ body }: Kept) {
	if (body.type === "widget.setQuery" && body.name === "main") return body.id;
	if (body.type === "widget.update" && (body.display !== undefined || body.kind !== undefined))
		return body.id;
	return null;
}

export type Edits = {
	base: Doc;
	commands: readonly Kept[];
	model: Model | undefined;
	drop?: readonly string[];
};

/** Check each edit on both versions. Undo can reveal any of these intermediate results. */
function checkedReplay(
	head: Doc,
	{ base, model, drop, commands }: Edits,
	watch?: ReadonlySet<string>,
) {
	if (!drop && !commands.some((k) => selectionOf(k) !== null)) return replay(head, commands, watch);
	const outcomes: ReturnType<typeof replay>["outcomes"] = [];
	let original = base;
	let current = head;
	for (const authored of Map.groupBy(commands, (k) => k.revision).values()) {
		original = replay(original, authored).doc;
		const step = drop ? authored.filter((k) => !drop.includes(k.commandId)) : authored;
		const merged = replay(current, step, watch);
		const ids = new Set(step.flatMap((k) => selectionOf(k) ?? []));
		const conflicts = new Map(
			[current, original]
				.flatMap((before) => editedDisplayIssues(before, merged.doc, model, ids))
				.map((issue) => [String(issue.path[1]), issue]),
		);
		if (conflicts.size === 0) {
			current = merged.doc;
			outcomes.push(...merged.outcomes);
			continue;
		}
		for (const k of step) {
			const widget = selectionOf(k);
			const issue = widget === null ? null : conflicts.get(widget);
			if (widget !== null && issue) {
				outcomes.push({ commandId: k.commandId, applied: false, widget, issue });
				continue;
			}
			const accepted = replay(current, [k], watch);
			outcomes.push(...accepted.outcomes);
			current = accepted.doc;
		}
	}
	return { doc: current, outcomes };
}

/** Show edits that depend on the overlapping choice before an editor agrees to drop it. */
function linkedChoices(
	head: Doc,
	edits: Edits,
	merged: ReturnType<typeof replay>,
	overlaps: Preview["overlaps"],
) {
	if (overlaps.length === 0 || merged.outcomes.some((o) => !o.applied)) return overlaps;
	const drop = overlaps.map((o) => o.commandId);
	if (!edits.commands.some((k) => selectionOf(k) !== null && !drop.includes(k.commandId)))
		return overlaps;
	const refused = new Set(
		checkedReplay(head, { ...edits, drop })
			.outcomes.filter((o) => !o.applied)
			.map((o) => o.commandId),
	);
	if (refused.size === 0) return overlaps;
	const linked = merged.outcomes.flatMap((o) =>
		o.applied && refused.has(o.commandId)
			? (o.changes ?? []).flatMap((c) =>
					c.kind === "widget.edited"
						? [{ widget: c.widget, commandId: o.commandId, parts: c.parts }]
						: [],
				)
			: [],
	);
	return overlaps.map((o) => {
		const dropWith = linked
			.filter((c) => c.widget === o.widget.id)
			.map(({ commandId, parts }) => ({ commandId, parts }));
		return dropWith.length > 0 ? { ...o, dropWith } : o;
	});
}

export function replayForReview(
	head: Doc,
	edits: Edits,
	theirs?: ReturnType<typeof publishedParts>,
) {
	if (!theirs || theirs.size === 0) return { ...checkedReplay(head, edits), overlaps: [] };
	const merged = checkedReplay(head, edits, new Set(theirs.keys()));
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
	return { ...merged, overlaps: linkedChoices(head, edits, merged, overlaps) };
}
