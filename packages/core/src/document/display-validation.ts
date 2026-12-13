import type { Model } from "../model/types";
import type { Issue } from "../types/primitives";
import { canonical } from "../value/canonical";
import { displayIssues, displayOf, isRecord, unknownDisplayIssues } from "./display";
import { comparisonIssues } from "./display-comparisons";
import { displacedEntries, displayEntryIssues, namesValues } from "./display-entries";
import type { Doc, Widget } from "./types";

/**
 * What is wrong with one widget's display: each option of the wrong type for its kind, and
 * each option that names a value its query does not have (`displayEntryIssues`).
 */
function knownIssues(widget: Widget, path: Issue["path"], model?: Model, author = false): Issue[] {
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

/** The options of a widget as authored, including any its kind does not take. */
export function widgetDisplayIssues(
	widget: Widget,
	model?: Model,
	path: Issue["path"] = ["display"],
): Issue[] {
	return [
		...unknownDisplayIssues(widget.kind, widget.display, path),
		...knownIssues(widget, path, model, true),
	];
}

/** A host with a model also checks the drill fields the rows can open. */
export function documentDisplayIssues(doc: Doc, model?: Model): Issue[] {
	return Object.entries(doc.widgets).flatMap(([id, widget]) =>
		widgetDisplayIssues(widget, model, ["widgets", id, "display"]),
	);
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
export function editedDisplayIssues(
	before: Doc,
	after: Doc,
	model?: Model,
	only?: ReadonlySet<string>,
): Issue[] {
	return (only ? [...only] : Object.keys(after.widgets)).flatMap((id) => {
		const widget = after.widgets[id];
		if (!widget) return [];
		const prior = before.widgets[id];
		if (prior === widget) return [];
		const path = ["widgets", id, "display"];
		const was: unknown = prior?.display;
		const old = isRecord(was) ? was : {};
		const now: unknown = widget.display;
		const previous = prior ? knownIssues(prior, path, model) : [];
		const moved = prior ? displacedEntries(prior, widget) : [];
		const changed = moved.map(
			({ option }): Issue => ({
				code: "DISPLAY_INVALID",
				path: [...path, option],
				message: `Changing the query would redirect “${option}”. Keep the selected entry or choose its replacement.`,
			}),
		);
		return changed.concat(
			knownIssues(widget, path, model).filter((found) => {
				// An issue names one option, or the display itself when it is not an object at all.
				const option = String(found.path[path.length] ?? "display");
				if (moved.some((m) => m.option === option)) return false;
				const [set, had] = isRecord(now) ? [held(now, option), held(old, option)] : [now, was];
				return (
					canonical(set ?? null) !== canonical(had ?? null) ||
					((option === "comparisons" || namesValues(widget.kind, option)) &&
						!previous.some((issue) => canonical(issue.path) === canonical(found.path)))
				);
			}),
		);
	});
}
