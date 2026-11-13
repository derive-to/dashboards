import { z } from "zod";
import type { Doc, TabId } from "../document/types";
import type { Picks } from "../query/types";
import { grain, name, op, primitive } from "./query";

/** One control's pick as a viewer sends it: values with an operator, a date range, or one value. */
const pick = z.union([
	z.strictObject({ op, values: z.array(primitive).max(100).readonly() }),
	z.strictObject({ last: z.int().min(1).max(10_000), unit: grain, includeCurrent: z.boolean() }),
	z.strictObject({ from: z.string().max(40), to: z.string().max(40) }),
	primitive,
]);

/** A viewer's picks by control id, as the tile endpoints and a shared link accept them. */
export const picksSchema = z.record(name, pick);

/** What a link carries: the tab open and the filters set. Never who is looking or what they may see. */
export type ViewState = { tab?: TabId; picks: Picks };

const TAB = "tab";
const FILTER = "f.";

/**
 * A view as URL search parameters under a prefix (default `dd.`), so a host puts them in its
 * own URL beside its own parameters. Each pick is JSON, so any value round-trips.
 */
export function encodeView(view: ViewState, prefix = "dd."): [string, string][] {
	const tab: [string, string][] = view.tab === undefined ? [] : [[`${prefix}${TAB}`, view.tab]];
	return [
		...tab,
		...Object.entries(view.picks).map(([id, value]): [string, string] => [
			`${prefix}${FILTER}${id}`,
			JSON.stringify(value),
		]),
	];
}

/** A pick from its JSON, or null when it is not JSON or not a pick. */
function readPick(text: string) {
	try {
		const parsed = pick.safeParse(JSON.parse(text));
		return parsed.success ? { value: parsed.data } : null;
	} catch {
		return null;
	}
}

/** One parameter of a view, read against the dashboard: a tab, a pick, or nothing it has. */
function readParam(doc: Doc, rest: string, text: string) {
	if (rest === TAB) return doc.tabs.some((t) => t.id === text) ? { tab: text } : null;
	const id = rest.startsWith(FILTER) ? rest.slice(FILTER.length) : null;
	const read = readPick(text);
	if (id === null || read === null || !doc.controls.some((c) => c.id === id)) return null;
	return { pick: { id, value: read.value } };
}

/**
 * A view read back from URL search parameters, against the dashboard it opens: a tab or filter
 * the dashboard does not have, or a value that is not a pick, is left out and named in
 * `dropped`, so the viewer is told rather than shown something else. A link never widens
 * access: the picks only narrow, and the server applies the viewer's own access as always.
 */
export function decodeView(
	doc: Doc,
	params: Iterable<readonly [string, string]>,
	prefix = "dd.",
): { view: ViewState; dropped: string[] } {
	const picks: Picks = {};
	const dropped: string[] = [];
	let tab: TabId | undefined;
	for (const [key, text] of params) {
		if (!key.startsWith(prefix)) continue;
		const read = readParam(doc, key.slice(prefix.length), text);
		if (read === null) dropped.push(key);
		else if ("tab" in read) tab = read.tab;
		else picks[read.pick.id] = read.pick.value;
	}
	return { view: { ...(tab === undefined ? {} : { tab }), picks }, dropped };
}
