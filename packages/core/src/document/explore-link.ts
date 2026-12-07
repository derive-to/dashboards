import { fromBase64Url, toBase64Url } from "../value/base64url";
import type { Widget } from "./types";

/**
 * The version of the text a chart being explored is written as in a link, its first character.
 * A later format takes another, so a link written in this one is never read as that one: a
 * version this code does not know reads as no chart (`decodeExplore`), never as a wrong one.
 */
const EXPLORE_VERSION = "1";

/**
 * A chart being explored as text for an address: the version, then base64url of the widget's
 * JSON. Safe as a URL fragment or as one query value, with nothing to escape. It carries the
 * chart, never access: whoever opens it asks the server as themselves. `decodeExplore` (from
 * `derive-dashboards/core/schema`) reads it back and checks it.
 */
export function encodeExplore(widget: Widget): string {
	return `${EXPLORE_VERSION}${toBase64Url(JSON.stringify(widget))}`;
}

/**
 * The JSON an explore text holds, before any check: undefined for a version this code does not
 * know, or for text that is not base64url of JSON. Never throws.
 */
export function exploreJson(text: string): unknown {
	if (!text.startsWith(EXPLORE_VERSION)) return undefined;
	try {
		return JSON.parse(fromBase64Url(text.slice(EXPLORE_VERSION.length)));
	} catch {
		return undefined;
	}
}
