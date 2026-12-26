import type { DrillState, Picks, Tab } from "@derive-to/dashboards-core";
import { useMemo, useRef, useState } from "react";
import { useDashboards } from "../context";
import { BoardFactsContext, useBoardFacts } from "../kinds/context";
import { useDashboardMotion } from "../motion";
import { OwnCache } from "../own-cache";
import { Tile } from "../Tile";
import { TileRequestStatus } from "../TileRequestStatus";
import { Refused } from "../TileState";
import { useDashboard } from "../useDashboard";
import { NoneUpdatedContext, NotUpdatedContext, useTiles } from "../useTiles";
import type { DashboardDrillProps } from "./board";
import { type DrillHost, DrillHostContext } from "./host";
import { DrillPanel } from "./lazy";
import type { DrillChange } from "./state";

export type DashboardTileProps = DashboardDrillProps & {
	dashboardId: string;
	widgetId: string;
	/** Change this value to read tile data again under the host’s cache policy. */
	refreshKey?: string | number;
	/** The dashboard's filters, set by the host (a record page's own id, say). */
	picks?: Picks;
	/** The drill open under the tile, when the host keeps it (in its URL, say); its own otherwise. */
	state?: DrillState | undefined;
	/** The drill changed: with `state`, the host keeps the next one. */
	onStateChange?: DrillChange;
};

const NO_EVENTS = {};

/** The tile's drill host: drills start at this tile; the host may take one, else it opens here. */
function useTileHost(
	props: DashboardTileProps,
	picks: Picks,
	open: (state: DrillState) => void,
): DrillHost | null {
	const latest = useRef({ props, open });
	latest.current = { props, open };
	const { dashboardId, drill } = props;
	return useMemo(
		() =>
			drill === false
				? null
				: {
						origin: (id) => ({ kind: "dashboard", dashboardId, widgetId: id, picks }),
						onDrill: (state) => {
							let prevented = false;
							latest.current.props.onDrill?.({
								state,
								preventDefault: () => {
									prevented = true;
								},
							});
							if (!prevented) latest.current.open(state);
						},
					},
		[dashboardId, picks, drill],
	);
}

/**
 * One tile of a dashboard on its own, for a record page or a report: drawn as on its dashboard,
 * with the same drill. Unless the host takes a drill (`onDrill`), it opens under the tile.
 */
export function DashboardTile(props: DashboardTileProps) {
	return <SingleTile key={props.dashboardId} {...props} />;
}

function MissingTile({ failed }: { failed: boolean }) {
	const { messages } = useDashboards();
	const { mode } = useDashboardMotion();
	return (
		<div className="dd-tile-state" data-dd-motion={mode} aria-busy={failed ? undefined : true}>
			{failed ? messages.dashboardMissing : messages.loading}
		</div>
	);
}

function SingleTile(props: DashboardTileProps) {
	const { mode } = useDashboardMotion();
	const { dashboardId, widgetId } = props;
	const picks = useMemo(() => props.picks ?? {}, [props.picks]);
	const loaded = useDashboard(dashboardId, NO_EVENTS, { editable: false, opensWith: undefined });
	const facts = useBoardFacts(dashboardId, picks, loaded.doc);
	const widget = loaded.doc?.widgets[widgetId];
	const tab: Tab = {
		id: loaded.doc?.tabs[0]?.id ?? "tile",
		title: "",
		layout: [{ widget: widgetId, x: 0, y: 0, w: 12, h: 4 }],
	};
	const tiles = useTiles({
		dashboardId,
		doc: loaded.doc,
		tab,
		picks,
		source: { version: loaded.version },
		onStale: loaded.refresh,
		hold: !loaded.current,
		refreshKey: props.refreshKey,
	});
	const [own, setOwn] = useState<DrillState>();
	const controlled = "state" in props;
	const drill = controlled ? props.state : own;
	const change: DrillChange = (next, history) => {
		if (!controlled) setOwn(next);
		props.onStateChange?.(next, history);
	};
	const host = useTileHost(props, picks, (state) => {
		change(state, "push");
	});
	if (tiles.denial !== undefined) return <Refused message={tiles.denial} />;
	if (widget === undefined) return <MissingTile failed={loaded.error} />;
	return (
		<DrillHostContext.Provider value={host}>
			<div className="dd-dashboard-tile" data-dd-motion={mode}>
				<NotUpdatedContext.Provider value={tiles.notUpdated}>
					<NoneUpdatedContext.Provider value={tiles.noneUpdated}>
						<BoardFactsContext.Provider value={facts}>
							<Tile
								widgetId={widgetId}
								widget={widget}
								result={tiles.results.get(widgetId)}
								loading={tiles.pending.has(widgetId)}
								asking={tiles.asked.has(widgetId)}
							/>
						</BoardFactsContext.Provider>
					</NoneUpdatedContext.Provider>
				</NotUpdatedContext.Provider>
				<TileRequestStatus
					stale={tiles.notUpdated}
					updating={tiles.updating}
					signedOut={loaded.signedOut || tiles.signedOut}
					unreachable={loaded.unreachable}
				/>
				<OwnCache key={tiles.drillRevision}>
					{tiles.drillRefused(widgetId) ? null : (
						<DrillPanel {...props} state={drill} title={widget.title} onStateChange={change} />
					)}
				</OwnCache>
			</div>
		</DrillHostContext.Provider>
	);
}
