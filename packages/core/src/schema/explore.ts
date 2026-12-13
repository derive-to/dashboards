import { exploreJson } from "../document/explore-link";
import type { Widget } from "../document/types";
import { parseWidget } from "./commands";

/**
 * The chart an explore link carries (`encodeExplore` wrote it), checked by the schema a draft's
 * `widget.add` checks a new widget with: a widget the server would refuse to add is no chart.
 * Undefined for an unknown version, text that does not read, or a widget that does not pass.
 * Never throws, whatever the text.
 */
export function decodeExplore(text: string): Widget | undefined {
	const json = exploreJson(text);
	if (json === undefined) return undefined;
	const parsed = parseWidget(json);
	return parsed.ok ? parsed.widget : undefined;
}
