import type { Issue } from "../types/primitives";
import { type Change, widgetDiff } from "./diff";
import { reduce } from "./reduce";
import type { CommandBody, CommandId, Doc, WidgetId } from "./types";

/** A command a draft recorded: its id, and what it does. */
export type Recorded = { commandId: CommandId; body: CommandBody };

/** How one recorded command fared on a newer version: applied, or refused with why and the widget it needed. */
export type Replayed =
	| { commandId: CommandId; applied: true; changes?: readonly Change[] }
	| { commandId: CommandId; applied: false; issue: Issue; widget?: WidgetId };

/** The widget a command addresses, if it addresses one. */
export function commandWidget(body: CommandBody): WidgetId | undefined {
	return body.type.startsWith("widget.") && "id" in body ? body.id : undefined;
}

function widgetChanges(before: Doc, after: Doc, body: CommandBody, watch: ReadonlySet<WidgetId>) {
	const widget = commandWidget(body);
	if (widget !== undefined) return watch.has(widget) ? widgetDiff(before, after, widget) : [];
	if (before.widgets === after.widgets) return [];
	return [...watch].flatMap((id) =>
		before.widgets[id] === after.widgets[id] ? [] : widgetDiff(before, after, id),
	);
}

/**
 * A draft's commands replayed on a newer version, every one tried: those that apply make the
 * merged document, and each refused one is reported with its reason instead of stopping the
 * rest. The merged document is what a publish would make if the refused ones were dropped.
 * With `watch`, each applied command reports its direct changes to those widgets, including
 * widgets deleted with a tab. Layout shifts of other widgets are incidental.
 */
export function replay(
	doc: Doc,
	commands: readonly Recorded[],
	watch?: ReadonlySet<WidgetId>,
): { doc: Doc; outcomes: Replayed[] } {
	let current = doc;
	const outcomes: Replayed[] = [];
	for (const { commandId, body } of commands) {
		const outcome = reduce(current, body);
		if (outcome.ok) {
			outcomes.push({
				commandId,
				applied: true,
				...(watch === undefined
					? {}
					: { changes: widgetChanges(current, outcome.doc, body, watch) }),
			});
			current = outcome.doc;
			continue;
		}
		const widget = commandWidget(body);
		outcomes.push({
			commandId,
			applied: false,
			issue: outcome.issue,
			...(widget === undefined ? {} : { widget }),
		});
	}
	return { doc: current, outcomes };
}
