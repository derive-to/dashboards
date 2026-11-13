import type { Issue } from "../types/primitives";
import { reduce } from "./reduce";
import type { CommandBody, CommandId, Doc, WidgetId } from "./types";

/** A command a draft recorded: its id, and what it does. */
export type Recorded = { commandId: CommandId; body: CommandBody };

/** How one recorded command fared on a newer version: applied, or refused with why and the widget it needed. */
export type Replayed =
	| { commandId: CommandId; applied: true }
	| { commandId: CommandId; applied: false; issue: Issue; widget?: WidgetId };

/** The widget a command addresses, if it addresses one. */
export function commandWidget(body: CommandBody): WidgetId | undefined {
	return body.type.startsWith("widget.") && "id" in body ? body.id : undefined;
}

/**
 * A draft's commands replayed on a newer version, every one tried: those that apply make the
 * merged document, and each refused one is reported with its reason instead of stopping the
 * rest. The merged document is what a publish would make if the refused ones were dropped.
 */
export function replay(
	doc: Doc,
	commands: readonly Recorded[],
): { doc: Doc; outcomes: Replayed[]; refused: number } {
	let current = doc;
	const outcomes: Replayed[] = [];
	for (const { commandId, body } of commands) {
		const outcome = reduce(current, body);
		if (outcome.ok) {
			current = outcome.doc;
			outcomes.push({ commandId, applied: true });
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
	return { doc: current, outcomes, refused: outcomes.filter((o) => !o.applied).length };
}
