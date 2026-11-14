"use client";

export { WidgetPreview } from "./builder/Preview";
export { type Builder, useBuilder } from "./builder/useBuilder";
export { WidgetBuilder, type WidgetBuilderProps } from "./builder/WidgetBuilder";
export {
	type ClientOptions,
	createDashboardsClient,
	type DashboardsClient,
	DashboardsError,
	type DashboardsErrorCode,
	type DashboardsServer,
	type TypedCall,
} from "./client";
export {
	DashboardsProvider,
	type DashboardsProviderProps,
	type LinkComponent,
	type LinkProps,
	useDashboards,
} from "./context";
export { Dashboard, type DashboardProps } from "./Dashboard";
export { DashboardList } from "./DashboardList";
export {
	type Attempt,
	type DraftClosed,
	type DraftEditor,
	type DraftStatus,
	useDraft,
} from "./draft";
export type { DashboardDrillProps, DrillEvent } from "./drill/board";
export { DashboardTile, type DashboardTileProps } from "./drill/DashboardTile";
export { DrillPanel, type DrillPanelProps } from "./drill/DrillPanel";
export type { ItemHelpers, ItemOptions } from "./drill/Items";
export type { DrillMarkProps, TileDrill } from "./drill/props";
export { type DrillChange, type DrillHistory, drillFrom } from "./drill/state";
export { type DrillController, type DrillOptions, useDrill } from "./drill/useDrill";
export { type DrillMessages, ENGLISH_DRILL } from "./drill/words";
export { EditBar } from "./EditBar";
export { FilterBar } from "./FilterBar";
export { formatBucket, formatCell, formatInstant, formatTick, plotValue } from "./format";
export { HistoryPanel, VersionBar } from "./History";
export { type CellFormat, ENGLISH, type Messages } from "./messages";
export { ChangeList, Panel } from "./Panel";
export { ReviewPanel } from "./ReviewPanel";
export type { ClientSchemas } from "./read";
export {
	NumberTile,
	TableTile,
	type TileRenderer,
	type TileRendererProps,
} from "./renderers/index";
export { type Moved, type Review, useReview } from "./review";
export { ENGLISH_REVIEW, type ReviewMessages } from "./review-words";
export { Tile } from "./Tile";
// The layers <Dashboard> is made of, for a view of a host's own: the dashboard and its
// current version, its tiles as they stream in, and the whole board (view, draft, review, panels).
export { useBoard } from "./useBoard";
export { useDashboard } from "./useDashboard";
export { useTiles } from "./useTiles";
export type { ViewChange } from "./view";
