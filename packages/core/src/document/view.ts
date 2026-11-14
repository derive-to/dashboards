import type { DrillState, DrillTarget } from "../query/drill/types";
import { pickProblem } from "../query/picks";
import type { Control, Picks } from "../query/types";
import type { TabId } from "./types";

/**
 * What a link carries: the tab open, the filters set, and the drill open. Never who is looking
 * or what they may see.
 */
export type ViewState = { tab?: TabId; picks: Picks; drill?: DrillState };

/** The prefix a view's parameters go under by default, beside the host's own. */
export const VIEW_PREFIX = "dd.";

/** The parameter names a view uses, under the prefix. */
export const VIEW_KEYS = {
	tab: "tab",
	filter: "f.",
	drill: "drill",
	dashboard: "dashboard",
	version: "version",
	draft: "draft",
} as const;

/**
 * A view as URL search parameters under a prefix (default `dd.`), so a host puts them in its
 * own URL beside its own parameters. Each pick is JSON, so any value round-trips;
 * `decodeView` (from `derive-dashboards/core/schema`) reads them back.
 */
export function encodeView(view: ViewState, prefix = VIEW_PREFIX): [string, string][] {
	const tab: [string, string][] =
		view.tab === undefined ? [] : [[`${prefix}${VIEW_KEYS.tab}`, view.tab]];
	const drill: [string, string][] =
		view.drill === undefined ? [] : [[`${prefix}${VIEW_KEYS.drill}`, JSON.stringify(view.drill)]];
	return [
		...tab,
		...drill,
		...Object.entries(view.picks).map(([id, value]): [string, string] => [
			`${prefix}${VIEW_KEYS.filter}${id}`,
			JSON.stringify(value),
		]),
	];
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

/**
 * A view kept to what a dashboard can show: a tab it does not have, or a pick for a filter it
 * does not have or that does not fit that filter (`pickProblem`, the rule the tiles apply), is
 * left out and named in `dropped` (the tab's id, or the filter's label), so the viewer is told
 * rather than shown an error on every tile.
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
	// A drill into a widget the dashboard no longer has is closed, and said so.
	const drill = view.drill;
	const keepDrill =
		drill !== undefined && (doc.widgets === undefined || drill.widgetId in doc.widgets);
	const lostDrill = drill === undefined || keepDrill ? [] : [drill.widgetId];
	return {
		view: {
			...(tab === undefined ? {} : { tab }),
			picks: picks.kept,
			...(keepDrill ? { drill } : {}),
		},
		dropped: [...lostTab, ...picks.dropped, ...lostDrill],
	};
}

/**
 * A drill that stands alone as URL search parameters, for a page of the host's own: the
 * dashboard, its version and draft when pinned, the filters set and the drill. `decodeDrill`
 * (from `derive-dashboards/core/schema`) reads it back.
 */
export function encodeDrill(target: DrillTarget, prefix = VIEW_PREFIX): [string, string][] {
	const { dashboardId, picks, version, draft, ...drill } = target;
	return [
		[`${prefix}${VIEW_KEYS.dashboard}`, dashboardId],
		...(version === undefined
			? []
			: [[`${prefix}${VIEW_KEYS.version}`, String(version)] as [string, string]]),
		...(draft === undefined ? [] : [[`${prefix}${VIEW_KEYS.draft}`, "1"] as [string, string]]),
		...encodeView({ picks, drill }, prefix),
	];
}
