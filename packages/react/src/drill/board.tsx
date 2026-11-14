import type { DrillOrigin, DrillState } from "@derive-to/dashboards-core";
import { lazy, type ReactNode, Suspense, useMemo, useRef } from "react";
import type { TileSource } from "../tile-keys";
import type { Board } from "../useBoard";
import { type DrillHost, DrillHostContext } from "./host";
import type { ItemOptions } from "./Items";

/** The panel, loaded the first time a drill opens, so a dashboard that is never drilled never loads it. */
const DrillPanel = lazy(async () => ({ default: (await import("./DrillPanel")).DrillPanel }));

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
 * took the drill, open it beside the dashboard as a step Back undoes. Null when drilling is off.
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

/** The drill open beside the dashboard, in the side slot review and history use. */
export function DrillSide({ board, props }: { board: Board; props: DashboardDrillProps }) {
	const { drill } = board.view;
	if (drill === undefined || drill.origin.kind !== "dashboard") return null;
	const widget = board.shown?.doc.widgets[drill.origin.widgetId];
	return (
		<Suspense fallback={null}>
			<DrillPanel
				{...props}
				state={drill}
				title={widget?.title ?? ""}
				onStateChange={(next, history) => {
					board.view.setDrill(next, history);
				}}
			/>
		</Suspense>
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
	children: ReactNode;
}) {
	const { board } = props;
	const host = useDrillHost(props.id, board, props.drill);
	const panel = board.panels.panel;
	const drilling = board.view.drill !== undefined;
	return (
		<DrillHostContext.Provider value={host}>
			<div
				className="dd-dashboard"
				data-editing={board.edit.draft !== undefined}
				data-panel={panel !== undefined || drilling}
				data-drill={panel === undefined && drilling}
			>
				{props.children}
			</div>
		</DrillHostContext.Provider>
	);
}

export type { ViewChange } from "../view";
