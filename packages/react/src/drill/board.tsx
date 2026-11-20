import type { DrillOrigin, DrillState } from "@derive-to/dashboards-core";
import { type ReactNode, useMemo, useRef } from "react";
import { useDashboards } from "../context";
import type { TileSource } from "../tile-keys";
import type { Board } from "../useBoard";
import { DrillDrawer } from "./DrillDrawer";
import { type DrillHost, DrillHostContext } from "./host";
import type { ItemOptions } from "./Items";
import { DrillPanel } from "./lazy";

/** A drill about to open: the host may take it (`preventDefault`) and open it its own way. */
export type DrillEvent = { state: DrillState; preventDefault: () => void };

/** What `<Dashboard>` takes for drilling, beside the item options its panel passes on. */
export type DashboardDrillProps = ItemOptions & {
	/** `false` turns drilling off: no mark opens, no Rows button. */
	drill?: false;
	/** A drill is opening; call `preventDefault` to open it in a page or drawer of your own. */
	onDrill?: (event: DrillEvent) => void;
};

/** Which document a drill reads, as the tiles shown read it: the draft, an earlier version, or the published one. */
type Document = Extract<DrillOrigin, { kind: "dashboard" }>["document"];

function documentOf(source: TileSource): Document {
	if (source !== undefined && "draft" in source) return { draft: true };
	if (source !== undefined && "at" in source) return { version: source.at };
	return undefined;
}

/**
 * The dashboard's drill host: where a drill into each tile starts (this dashboard, the picks
 * set, the document shown) and what a click does: tell the host (`onDrill`), then, unless it
 * took the drill, open its drawer as a step Back undoes. Null when drilling is off.
 */
function useDrillHost(
	dashboardId: string,
	board: Board,
	props: DashboardDrillProps,
): DrillHost | null {
	const latest = useRef({ board, props });
	latest.current = { board, props };
	const source = board.shown?.source;
	const picks = board.view.picks;
	return useMemo(() => {
		if (props.drill === false || (source !== undefined && "merged" in source)) return null;
		const document = documentOf(source);
		return {
			origin: (widgetId: string): DrillOrigin => ({
				kind: "dashboard",
				dashboardId,
				widgetId,
				picks,
				...(document === undefined ? {} : { document }),
			}),
			onDrill: (state: DrillState) => {
				let prevented = false;
				latest.current.props.onDrill?.({
					state,
					preventDefault: () => {
						prevented = true;
					},
				});
				if (prevented) return;
				latest.current.board.panels.close();
				latest.current.board.view.setDrill(state, "push");
			},
		};
	}, [dashboardId, picks, source, props.drill]);
}

/** Open details over the board so the originating chart keeps its scale and position. */
export function DrillSide({ board, props }: { board: Board; props: DashboardDrillProps }) {
	const { messages } = useDashboards();
	const { drill } = board.view;
	if (drill === undefined || drill.origin.kind !== "dashboard") return null;
	const widget = board.shown?.doc.widgets[drill.origin.widgetId];
	const title = widget?.title ?? messages.drillTitle;
	return (
		<DrillDrawer
			widgetId={drill.origin.widgetId}
			title={title}
			close={() => {
				board.view.setDrill(undefined, "push");
			}}
		>
			<DrillPanel
				{...props}
				state={drill}
				title={title}
				onStateChange={(next, history) => {
					board.view.setDrill(next, history);
				}}
			/>
		</DrillDrawer>
	);
}

/**
 * The dashboard's frame, with drilling for its tiles: they open through its host, or not at all
 * when it is off. It says whether a side panel (review, history, a drill) is open, for layout.
 */
export function DrillScope(props: {
	id: string;
	board: Board;
	drill: DashboardDrillProps;
	/** How tiles sit when the dashboard is read: one ruled sheet, or cards with room between. */
	tiles: "sheet" | "cards";
	children: ReactNode;
}) {
	const { board } = props;
	const host = useDrillHost(props.id, board, props.drill);
	const panel = board.panels.panel;
	const drilling = board.view.drill !== undefined;
	return (
		// While editing, a click on a tile selects it to move or change it; it never opens a drill.
		<DrillHostContext.Provider value={board.edit.draft === undefined ? host : null}>
			<div
				className="dd-dashboard"
				data-editing={board.edit.draft !== undefined}
				data-tiles={props.tiles}
				data-panel={panel !== undefined}
				data-drill={panel === undefined && drilling}
			>
				{props.children}
			</div>
		</DrillHostContext.Provider>
	);
}

export type { ViewChange } from "../view";
