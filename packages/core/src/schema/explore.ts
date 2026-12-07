import { exploreJson } from "../document/explore-link";
import type { Widget } from "../document/types";
import { newWidgetSchema } from "./commands";
import { withNullOpValues } from "./null-ops";

/**
 * The chart an explore link carries (`encodeExplore` wrote it), checked by the schema a draft's
 * `widget.add` checks a new widget with: a widget the server would refuse to add is no chart.
 * Undefined for an unknown version, text that does not read, or a widget that does not pass.
 * Never throws, whatever the text.
 */
export function decodeExplore(text: string): Widget | undefined {
	const json = exploreJson(text);
	if (json === undefined) return undefined;
	const parsed = newWidgetSchema.safeParse(withNullOpValues(json));
	return parsed.success ? parsed.data : undefined;
}
