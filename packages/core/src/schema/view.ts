import { z } from "zod";
import { VIEW_KEYS, VIEW_PREFIX, type ViewState } from "../document/view";
import type { DrillTarget } from "../query/drill/types";
import type { Picks } from "../query/types";
import { drillStateSchema } from "./drill";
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
	const view = { ...(tab === undefined ? {} : { tab }), picks };
	return { view: drill === undefined ? view : { ...view, drill }, dropped };
}

/** The parameters a stand-alone drill adds to a view's, read from their text. */
function targetParts(params: readonly (readonly [string, string])[], prefix: string) {
	const get = (key: string) => params.find(([k]) => k === `${prefix}${key}`)?.[1];
	const version = Number(get(VIEW_KEYS.version));
	return {
		dashboardId: get(VIEW_KEYS.dashboard),
		...(Number.isInteger(version) && version >= 0 ? { version } : {}),
		...(get(VIEW_KEYS.draft) === "1" ? { draft: true as const } : {}),
	};
}

/**
 * A stand-alone drill read back from URL search parameters (`encodeDrill` wrote them). Each part
 * is checked as `decodeView` checks a view's; `drill` is undefined when the parameters name no
 * dashboard or no drill, and `dropped` names what could not be read. The server checks the
 * drill again against the tile, so a link can only narrow what its reader may see.
 */
export function decodeDrill(
	params: Iterable<readonly [string, string]>,
	prefix = VIEW_PREFIX,
): { drill?: DrillTarget; dropped: string[] } {
	const all = [...params];
	const known = new Set(
		[VIEW_KEYS.dashboard, VIEW_KEYS.version, VIEW_KEYS.draft].map((k) => `${prefix}${k}`),
	);
	const { view, dropped } = decodeView(
		all.filter(([k]) => !known.has(k)),
		prefix,
	);
	const { dashboardId, ...pinned } = targetParts(all, prefix);
	if (dashboardId === undefined || view.drill === undefined) return { dropped };
	return { drill: { ...view.drill, ...pinned, dashboardId, picks: view.picks }, dropped };
}
