import type { DrillState, Picks, Tab } from "@derive-to/dashboards-core";
import { useMemo, useRef, useState } from "react";
import { useDashboards } from "../context";
import { Tile } from "../Tile";
import { useDashboard } from "../useDashboard";
import { useTiles } from "../useTiles";
import type { DashboardDrillProps } from "./board";
import { DrillPanel } from "./DrillPanel";
import { type DrillHost, DrillHostContext } from "./host";

export type DashboardTileProps = DashboardDrillProps & {
	dashboardId: string;
	widgetId: string;
	/** The dashboard's filters, set by the host (a record page's own id, say). */
	picks?: Picks;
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
	const { messages } = useDashboards();
	const { dashboardId, widgetId } = props;
	const picks = useMemo(() => props.picks ?? {}, [props.picks]);
	const loaded = useDashboard(dashboardId, NO_EVENTS, false);
	const widget = loaded.doc?.widgets[widgetId];
	const tab: Tab = {
		id: "tile",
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
	});
	const [drill, setDrill] = useState<DrillState>();
	const host = useTileHost(props, picks, setDrill);
	if (widget === undefined)
		return (
			<div className="dd-tile-state" aria-busy={loaded.error ? undefined : true}>
				{loaded.error ? messages.dashboardMissing : messages.loading}
			</div>
		);
	return (
		<DrillHostContext.Provider value={host}>
			<div className="dd-dashboard-tile">
				<Tile
					widgetId={widgetId}
					widget={widget}
					result={tiles.results.get(widgetId)}
					loading={tiles.pending.has(widgetId)}
				/>
				<DrillPanel
					{...props}
					state={drill}
					title={widget.title}
					onStateChange={(next) => {
						setDrill(next);
					}}
				/>
			</div>
		</DrillHostContext.Provider>
	);
}
