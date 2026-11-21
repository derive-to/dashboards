import type { Model } from "../model/types";
import type { Issue } from "../types/primitives";
import { canonical } from "../value/canonical";
import { displayIssues, displayOf, isRecord, unknownDisplayIssues } from "./display";
import { comparisonIssues } from "./display-comparisons";
import { displayEntryIssues } from "./display-entries";
import type { Doc, Widget } from "./types";

/**
 * What is wrong with one widget's display: each option of the wrong type for its kind, and
 * each option that names a value its query does not have (`displayEntryIssues`).
 */
function widgetDisplayIssues(
	widget: Widget,
	path: Issue["path"],
	model?: Model,
	author = false,
): Issue[] {
	const issues = [
		...displayIssues(widget.kind, widget.display, path),
		...displayEntryIssues(widget, path),
	];
	if (!model || widget.kind !== "table") return issues;
	const { comparisons } = displayOf("table", widget.display);
	if (!comparisons || Object.keys(comparisons).length === 0) return issues;
	return [
		...issues,
		...comparisonIssues(widget.queries["main"], comparisons, model, {
			path: [...path, "comparisons"],
			author,
		}),
	];
}

/**
 * Check each widget's options, a code dashboard's at start: strictly, so an option a built-in
 * kind does not take is named too. A host with a model also checks the drill fields its rows
 * can open. An edit (`editedDisplayIssues`) leaves an unknown option alone.
 */
export function documentDisplayIssues(doc: Doc, model?: Model): Issue[] {
	return Object.entries(doc.widgets).flatMap(([id, widget]) => {
		const path = ["widgets", id, "display"];
		return [
			...unknownDisplayIssues(widget.kind, widget.display, path),
			...widgetDisplayIssues(widget, path, model, true),
		];
	});
}

/** An option as an object holds it: none when it has no such option, which is not the same as holding null. */
const held = (display: Record<string, unknown>, option: string) =>
	Object.hasOwn(display, option) ? { is: display[option] ?? null } : null;

/**
 * What an edit did wrong to a display: each option of the wrong type that the edit set or
 * changed, at `widgets.<id>.display.<option>`. Only what the edit touched is checked: an option
 * stored before options were typed stays as it is, so it never blocks an edit of something
 * else, and replaying a draft's own commands never refuses one that was accepted.
 */
export function editedDisplayIssues(before: Doc, after: Doc, model?: Model): Issue[] {
	return Object.entries(after.widgets).flatMap(([id, widget]) => {
		const prior = before.widgets[id];
		if (prior === widget) return [];
		const path = ["widgets", id, "display"];
		const was: unknown = prior?.display;
		const old = isRecord(was) ? was : {};
		const now: unknown = widget.display;
		const previous = prior ? widgetDisplayIssues(prior, path, model) : [];
		return widgetDisplayIssues(widget, path, model).filter((found) => {
			// An issue names one option, or the display itself when it is not an object at all.
			const option = String(found.path[path.length] ?? "display");
			const [set, had] = isRecord(now) ? [held(now, option), held(old, option)] : [now, was];
			return (
				canonical(set ?? null) !== canonical(had ?? null) ||
				(option === "comparisons" &&
					!previous.some((issue) => canonical(issue.path) === canonical(found.path)))
			);
		});
	});
}
