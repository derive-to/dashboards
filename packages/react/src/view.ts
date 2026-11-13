import {
	type Doc,
	encodeView,
	type Picks,
	VIEW_PREFIX,
	type ViewState,
	viewFor,
} from "@derive-to/dashboards-core";
import { useState } from "react";

/**
 * The tab open and the filters set: the host's, when it passes `view` and `onViewChange` (to
 * keep them in its URL), else the dashboard's own. A view naming a tab or filter the dashboard
 * does not have keeps the rest, and `dropped` names what was left out.
 */
export function useView(
	doc: Doc | undefined,
	view: ViewState | undefined,
	onViewChange: ((view: ViewState) => void) | undefined,
	linkDropped: readonly string[] = [],
) {
	const [own, setOwn] = useState<ViewState>({ picks: {} });
	const wanted = view ?? own;
	const kept = doc === undefined ? { view: wanted, dropped: [] } : viewFor(doc, wanted);
	const set = (next: ViewState) => {
		setOwn(next);
		onViewChange?.(next);
	};
	return {
		tab: kept.view.tab,
		picks: kept.view.picks,
		dropped: [...linkDropped, ...kept.dropped],
		setTab: (tab: string) => {
			set({ ...kept.view, tab });
		},
		setPicks: (picks: Picks) => {
			set({ ...kept.view, picks });
		},
		current: kept.view,
	};
}

/**
 * A link to this view: the host's `linkFor`, or the page's own address with the view's
 * parameters in place of any it had. A link carries only the tab and filters; the person who
 * opens it sees what their own access allows.
 */
export function linkTo(view: ViewState, linkFor?: (view: ViewState) => string): string {
	if (linkFor !== undefined) return linkFor(view);
	const url = new URL(globalThis.location.href);
	const keys = Array.from(url.searchParams.keys());
	for (const key of keys) if (key.startsWith(VIEW_PREFIX)) url.searchParams.delete(key);
	for (const [key, value] of encodeView(view)) url.searchParams.set(key, value);
	return url.toString();
}
