import { VIEW_KEYS, VIEW_PREFIX, type ViewState } from "../document/view";
import type { Picks } from "../query/types";
import { drillStateSchema } from "./drill";
import { pick } from "./picks";
import { name } from "./query";

/** A pick from its JSON, or null when it is not JSON or not a pick. */
function readPick(text: string) {
	try {
		const parsed = pick.safeParse(JSON.parse(text));
		return parsed.success ? { value: parsed.data } : null;
	} catch {
		return null;
	}
}

/** A drill from its JSON, or null when it is not one. */
function readDrill(text: string) {
	try {
		const parsed = drillStateSchema.safeParse(JSON.parse(text));
		return parsed.success ? { drill: parsed.data } : null;
	} catch {
		return null;
	}
}

/** One parameter of a view: a tab, a pick, a drill, or something that is neither. */
function readParam(rest: string, text: string) {
	if (rest === VIEW_KEYS.tab) return { tab: text };
	if (rest === VIEW_KEYS.drill) return readDrill(text);
	const id = rest.startsWith(VIEW_KEYS.filter) ? rest.slice(VIEW_KEYS.filter.length) : "";
	const read = readPick(text);
	if (!name.safeParse(id).success || read === null) return null;
	return { pick: { id, value: read.value } };
}

/**
 * A view read back from URL search parameters (`encodeView` wrote them): each pick checked as
 * the tile endpoints check one, and a parameter that is not a view's left out and named in
 * `dropped` (by its filter id), so the host can pass them to `<Dashboard linkDropped>`. Parameters without the prefix are the host's and are ignored. The dashboard then
 * keeps only the tab and filters it has (`viewFor`), and the server applies the viewer's own
 * access as always: a link never widens what anyone sees.
 */
export function decodeView(
	params: Iterable<readonly [string, string]>,
	prefix = VIEW_PREFIX,
): { view: ViewState; dropped: string[] } {
	const picks: Picks = {};
	const dropped: string[] = [];
	let tab: string | undefined;
	let drill: ViewState["drill"];
	for (const [key, text] of params) {
		if (!key.startsWith(prefix)) continue;
		const rest = key.slice(prefix.length);
		const read = readParam(rest, text);
		// Named as a person reads it: the filter's id, or the parameter when it is not one.
		if (read === null)
			dropped.push(rest.startsWith(VIEW_KEYS.filter) ? rest.slice(VIEW_KEYS.filter.length) : rest);
		else if ("tab" in read) tab = read.tab;
		else if ("drill" in read) drill = read.drill;
		else picks[read.pick.id] = read.pick.value;
	}
	// An address is the whole view: with no drill in it, no drill is open (Back to before one closes it).
	return { view: { ...(tab === undefined ? {} : { tab }), picks, drill }, dropped };
}
