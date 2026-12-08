import { encodeExplore, type Widget } from "derive-dashboards/core";
import { decodeExplore } from "derive-dashboards/core/schema";
import { Explore, type ExploredFrom } from "derive-dashboards/react";
import { useEffect, useState } from "react";
import { fromEntry } from "./explore-entry";
import { STARTS } from "./explore-starts";

/** Explore is open (`?explore`), with the chart in the address's fragment. */
const exploring = () => new URLSearchParams(globalThis.location.search).has("explore");

/** The address of Explore on a chart: `?explore#<chart>`, keeping Acme's own switches. */
function exploreAddress(chart: Widget | undefined): string {
	const current = new URLSearchParams(globalThis.location.search);
	const kept = [...current].filter(([key]) => key === "bar" || key === "suggest");
	const query = new URLSearchParams([["explore", ""], ...kept])
		.toString()
		.replace("explore=", "explore");
	return `?${query}${chart === undefined ? "" : `#${encodeExplore(chart)}`}`;
}

/** The chart a link to Explore carries, or none for a link without one or one this version cannot read. */
const linked = () => decodeExplore(globalThis.location.hash.slice(1));

/**
 * Acme's Explore page. The chart lives in the address's fragment, written on every change, so
 * reload and Back keep it and Copy link copies it. `from` is the tile it was opened from, kept
 * in the entry's state (`fromEntry`): Save to tile is offered wherever that entry is shown.
 */
export function ExplorePage(props: {
	from: ExploredFrom | undefined;
	onOpenDashboard: (id: string, at: { widgetId: string }) => void;
}) {
	const [chart] = useState(linked);
	return (
		<Explore
			{...(chart === undefined ? {} : { chart })}
			{...(props.from === undefined ? {} : { from: props.from })}
			onStateChange={(_, made) => {
				globalThis.history.replaceState(globalThis.history.state, "", exploreAddress(made));
			}}
			onOpenDashboard={props.onOpenDashboard}
			starts={STARTS}
		/>
	);
}

/** Explore as it is open: the tile it was opened from, and which entry of the history it is. */
type Exploring = { from?: ExploredFrom; entry: number };

/** The entry after this one: a page of its own, which reads its chart from the address again. */
const nextEntry = (was: Exploring | undefined) => (was?.entry ?? 0) + 1;

/**
 * Whether Explore is open, and the tile it was opened from; and the tile a dashboard opened
 * from Explore brings into view, in edit mode (`landing`). `open` goes to Explore on a chart
 * (none from the nav), a new entry in the history; `leave` comes back, and says how the
 * dashboard's address is written: a new entry where Explore added or saved a tile. Each entry
 * is a page of its own (`entry` is its key), so Explore pressed again, Back and Forward each
 * show the chart their address has, and never the last one under another address.
 */
export function useExploring() {
	const [explore, setExplore] = useState<Exploring | undefined>(() =>
		exploring() ? { ...fromEntry(), entry: 0 } : undefined,
	);
	const [landed, setLanded] = useState<string>();
	// Back and Forward go between Explore and the dashboard as the address says.
	useEffect(() => {
		const onPop = () => {
			setExplore((was) => (exploring() ? { ...fromEntry(), entry: nextEntry(was) } : undefined));
		};
		globalThis.addEventListener("popstate", onPop);
		return () => {
			globalThis.removeEventListener("popstate", onPop);
		};
	}, []);
	return {
		explore,
		landing: landed === undefined ? {} : { startEditing: true, inView: landed },
		landedKey: landed ?? "",
		open: (chart?: Widget, from?: ExploredFrom) => {
			// The address first: the new entry's page reads its chart from it. The tile goes in
			// the entry's state, so coming back to this entry brings Save to tile back.
			const state = from === undefined ? null : { from };
			globalThis.history.pushState(state, "", exploreAddress(chart));
			setExplore((was) => ({ ...(from === undefined ? {} : { from }), entry: nextEntry(was) }));
		},
		leave: (at?: { widgetId: string }): "push" | "replace" => {
			setExplore(undefined);
			setLanded(at?.widgetId);
			return at === undefined ? "replace" : "push";
		},
	};
}

/** Explore in Acme's nav, above the dashboards: the page for a new question. */
export function ExploreLink(props: { current: boolean; onPress: () => void }) {
	return (
		<button
			type="button"
			className="dd-button acme-explore"
			aria-current={props.current ? "page" : undefined}
			onClick={props.onPress}
		>
			Explore
		</button>
	);
}
