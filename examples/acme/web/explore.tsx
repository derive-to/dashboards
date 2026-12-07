import { encodeExplore, type Widget } from "derive-dashboards/core";
import { decodeExplore } from "derive-dashboards/core/schema";
import { Explore, type ExploredFrom } from "derive-dashboards/react";
import { useEffect, useState } from "react";

/** Explore is open (`?explore`), with the chart in the address's fragment. */
export const exploring = () => new URLSearchParams(globalThis.location.search).has("explore");

/** The address of Explore on a chart: `?explore#<chart>`, keeping Acme's own switches. */
export function exploreAddress(chart: Widget | undefined): string {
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
 * in memory: Save to tile is offered until the page is reloaded.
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
		/>
	);
}

/**
 * Whether Explore is open, and the tile it was opened from; and the tile a dashboard opened
 * from Explore brings into view, in edit mode (`landing`). `open` goes to Explore on a chart
 * (none from the nav), a new entry in the history; `leave` comes back, and says how the
 * dashboard's address is written: a new entry where Explore added or saved a tile.
 */
export function useExploring() {
	const [explore, setExplore] = useState<{ from?: ExploredFrom } | undefined>(() =>
		exploring() ? {} : undefined,
	);
	const [landed, setLanded] = useState<string>();
	// Back and Forward go between Explore and the dashboard as the address says.
	useEffect(() => {
		const onPop = () => {
			setExplore((was) => (exploring() ? (was ?? {}) : undefined));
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
			setExplore(from === undefined ? {} : { from });
			globalThis.history.pushState(null, "", exploreAddress(chart));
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
