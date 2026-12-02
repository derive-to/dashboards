import {
	type Doc,
	type DrillState,
	encodeView,
	type Picks,
	VIEW_PREFIX,
	type ViewState,
	viewFor,
} from "@derive-to/dashboards-core";
import { useMemo, useState } from "react";
import type { DrillHistory } from "./drill/state";

/**
 * How a view changed: `push` for a step Back should undo (a drill opened or a step deeper),
 * `replace` for the rest. The library never writes history itself; the host decides.
 */
export type ViewChange = { history: DrillHistory };

/**
 * The tab open, the filters set and the drill open: the host's, when it passes `view` and
 * `onViewChange` (to keep them in its URL), else the dashboard's own. A host view without a
 * `drill` key keeps the dashboard's own drill. A view naming a tab,
 * filter or widget the dashboard does not have keeps the rest, and `dropped` names what was left out.
 */
export function useView(
	doc: Doc | undefined,
	view: ViewState | undefined,
	onViewChange: ((view: ViewState, change: ViewChange) => void) | undefined,
	linkDropped: readonly string[] = [],
) {
	const [own, setOwn] = useState<ViewState>({ picks: {} });
	// A host view with no `drill` key (one rebuilt as { tab, picks }) leaves the drill to the
	// dashboard, so drilling still works; one that says `drill: undefined` closes it.
	const kept = useMemo(() => {
		const wanted =
			view === undefined
				? own
				: "drill" in view || own.drill === undefined
					? view
					: { ...view, drill: own.drill };
		return doc === undefined ? { view: wanted, dropped: [] } : viewFor(doc, wanted);
	}, [doc, own, view]);
	const set = (next: ViewState, history: DrillHistory = "replace") => {
		setOwn(next);
		onViewChange?.(next, { history });
	};
	const { drill: _drill, ...base } = kept.view;
	return {
		tab: kept.view.tab,
		picks: kept.view.picks,
		drill: kept.view.drill,
		dropped: [...linkDropped, ...kept.dropped],
		setTab: (tab: string) => {
			set({ ...base, tab });
		},
		// New filters change what every tile reads, so a drill open on the old ones closes.
		setPicks: (picks: Picks) => {
			set({ ...base, picks });
		},
		setDrill: (drill: DrillState | undefined, history: DrillHistory) => {
			set(drill === undefined ? base : { ...base, drill }, history);
		},
		current: kept.view,
	};
}

/**
 * A link to this view: the host's `linkFor`, or the page's own address with the view's
 * parameters in place of any it had. A link carries the tab, the filters and the drill; the
 * person who opens it sees what their own access allows.
 */
export function linkTo(view: ViewState, linkFor?: (view: ViewState) => string): string {
	if (linkFor !== undefined) return linkFor(view);
	const url = new URL(globalThis.location.href);
	const keys = Array.from(url.searchParams.keys());
	for (const key of keys) if (key.startsWith(VIEW_PREFIX)) url.searchParams.delete(key);
	for (const [key, value] of encodeView(view)) url.searchParams.set(key, value);
	return url.toString();
}
