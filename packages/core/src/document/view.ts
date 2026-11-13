import type { Picks } from "../query/types";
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
 * `decodeView` (from `@derive-dashboards/core/schema`) reads them back.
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

/**
 * A view kept to what a dashboard has: a tab or filter it does not have is left out and named,
 * so the viewer is told rather than shown something else.
 */
export function viewFor(
	doc: { tabs: readonly { id: TabId }[]; controls: readonly { id: string }[] },
	view: ViewState,
): { view: ViewState; dropped: string[] } {
	const tabKnown = view.tab === undefined || doc.tabs.some((t) => t.id === view.tab);
	const known = Object.entries(view.picks).filter(([id]) => doc.controls.some((c) => c.id === id));
	const dropped = [
		...(tabKnown || view.tab === undefined ? [] : [view.tab]),
		...Object.keys(view.picks).filter((id) => !doc.controls.some((c) => c.id === id)),
	];
	return {
		view: {
			...(tabKnown && view.tab !== undefined ? { tab: view.tab } : {}),
			picks: Object.fromEntries(known),
		},
		dropped,
	};
}
