import { pickProblem } from "../query/picks";
import type { Control, Picks } from "../query/types";
import type { TabId } from "./types";

/** What a link carries: the tab open and the filters set. Never who is looking or what they may see. */
export type ViewState = { tab?: TabId; picks: Picks };

/** The prefix a view's parameters go under by default, beside the host's own. */
export const VIEW_PREFIX = "dd.";

/** The parameter names a view uses, under the prefix. */
export const VIEW_KEYS = { tab: "tab", filter: "f." } as const;

/**
 * A view as URL search parameters under a prefix (default `dd.`), so a host puts them in its
 * own URL beside its own parameters. Each pick is JSON, so any value round-trips;
 * `decodeView` (from `@derive-to/dashboards-core/schema`) reads them back.
 */
export function encodeView(view: ViewState, prefix = VIEW_PREFIX): [string, string][] {
	const tab: [string, string][] =
		view.tab === undefined ? [] : [[`${prefix}${VIEW_KEYS.tab}`, view.tab]];
	return [
		...tab,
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
	doc: { tabs: readonly { id: TabId }[]; controls: readonly Control[] },
	view: ViewState,
): { view: ViewState; dropped: string[] } {
	const tab = doc.tabs.find((t) => t.id === view.tab)?.id;
	const picks = keptPicks(doc.controls, view.picks);
	const lostTab = view.tab === undefined || tab !== undefined ? [] : [view.tab];
	return {
		view: { ...(tab === undefined ? {} : { tab }), picks: picks.kept },
		dropped: [...lostTab, ...picks.dropped],
	};
}
