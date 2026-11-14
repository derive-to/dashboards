import type { DrillState } from "../query/drill/types";
import { pickProblem } from "../query/picks";
import type { Control, Picks } from "../query/types";
import type { TabId } from "./types";

/**
 * What a link carries: the tab open, the filters set, and the drill open. Never who is looking
 * or what they may see: a drill's path is sealed by the server, and every check runs again for
 * the person who opens it. `drill: undefined` says no drill is open; a view with no `drill` key
 * leaves the drill to the dashboard.
 */
export type ViewState = { tab?: TabId; picks: Picks; drill?: DrillState | undefined };

/** The prefix a view's parameters go under by default, beside the host's own. */
export const VIEW_PREFIX = "dd.";

/** The parameter names a view uses, under the prefix. */
export const VIEW_KEYS = { tab: "tab", filter: "f.", drill: "drill" } as const;

/** How a view goes into a URL: under which prefix, and whether its drill goes with it. */
export type EncodeOptions = { prefix?: string; drill?: "inline" | "omit" };

/**
 * A view as URL search parameters under a prefix (default `dd.`), so a host puts them in its
 * own URL beside its own parameters. Each pick is JSON, so any value round-trips, and so is
 * the drill (`drill: "omit"` leaves it out, for a link to the dashboard alone);
 * `decodeView` (from `derive-dashboards/core/schema`) reads them back.
 */
export function encodeView(
	view: ViewState,
	options: string | EncodeOptions = {},
): [string, string][] {
	const { prefix = VIEW_PREFIX, drill = "inline" } =
		typeof options === "string" ? { prefix: options } : options;
	const tab: [string, string][] =
		view.tab === undefined ? [] : [[`${prefix}${VIEW_KEYS.tab}`, view.tab]];
	// A click the server has not normalized yet names a row of a sealed answer, too long for a
	// link: it is left out until the drill's answer gives back its sealed path.
	const pending = view.drill?.path.some((p) => p.includes("#")) === true;
	const drilled: [string, string][] =
		view.drill === undefined || drill === "omit" || pending
			? []
			: [[`${prefix}${VIEW_KEYS.drill}`, JSON.stringify(view.drill)]];
	return [
		...tab,
		...drilled,
		...Object.entries(view.picks).map(([id, value]): [string, string] => [
			`${prefix}${VIEW_KEYS.filter}${id}`,
			JSON.stringify(value),
		]),
	];
}

/**
 * An address's query with the view in it: the host's own parameters kept as they are, the view's
 * (under `prefix`, `dd.` by default) replaced. `withView(location.search, next).toString()`.
 */
export function withView(
	search: string | URLSearchParams,
	view: ViewState,
	options: string | EncodeOptions = {},
): URLSearchParams {
	const prefix = (typeof options === "string" ? options : options.prefix) ?? VIEW_PREFIX;
	const own = [...new URLSearchParams(search)].filter(([key]) => !key.startsWith(prefix));
	return new URLSearchParams([...own, ...encodeView(view, options)]);
}

/** The picks that fit the dashboard's filters, and the names of those that do not. */
function keptPicks(controls: readonly Control[], picks: Picks): { kept: Picks; dropped: string[] } {
	const kept: Picks = {};
	const dropped: string[] = [];
	for (const [id, pick] of Object.entries(picks)) {
		const control = controls.find((c) => c.id === id);
		if (control !== undefined && pickProblem(control, pick) === undefined) kept[id] = pick;
		else dropped.push(control?.label ?? id);
	}
	return { kept, dropped };
}

/** Whether a dashboard can still open a drill: one into a widget it has. */
function drillFits(
	doc: { widgets?: Readonly<Record<string, unknown>> },
	drill: DrillState,
): boolean {
	if (drill.origin.kind !== "dashboard") return false;
	return doc.widgets === undefined || Object.hasOwn(doc.widgets, drill.origin.widgetId);
}

/**
 * A view kept to what a dashboard can show: a tab it does not have, a pick for a filter it does
 * not have or that does not fit that filter (`pickProblem`, the rule the tiles apply), or a
 * drill into a widget it no longer has, is left out and named in `dropped`, so the viewer is
 * told rather than shown an error on every tile.
 */
export function viewFor(
	doc: {
		tabs: readonly { id: TabId }[];
		controls: readonly Control[];
		widgets?: Readonly<Record<string, unknown>>;
	},
	view: ViewState,
): { view: ViewState; dropped: string[] } {
	const tab = doc.tabs.find((t) => t.id === view.tab)?.id;
	const picks = keptPicks(doc.controls, view.picks);
	const lostTab = view.tab === undefined || tab !== undefined ? [] : [view.tab];
	const keep = view.drill !== undefined && drillFits(doc, view.drill);
	const lostDrill = view.drill === undefined || keep ? [] : [VIEW_KEYS.drill];
	return {
		view: {
			...(tab === undefined ? {} : { tab }),
			picks: picks.kept,
			...(keep && view.drill !== undefined ? { drill: view.drill } : {}),
		},
		dropped: [...lostTab, ...picks.dropped, ...lostDrill],
	};
}
