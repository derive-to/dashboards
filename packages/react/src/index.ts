"use client";

import type { DrillItem } from "@derive-to/dashboards-core";
import type { ItemFor as ItemsOf } from "./drill/item-type";

export { type AnswerMemory, createAnswerMemory } from "./answer-memory";
export { bucketName } from "./bucket-name";
export {
	type BuilderState,
	emptyBuilder as builderState,
	widgetOf as builtWidget,
} from "./builder/base";
export type { Favorites } from "./builder/Groups";
export { type Need, needOf } from "./builder/kind-needs";
export { WidgetPreview } from "./builder/Preview";
export type { EntryExtra } from "./builder/state";
export { type Builder, type HeldBuilder, useBuilder } from "./builder/useBuilder";
export type { BuilderExtras, WidgetBuilderProps } from "./builder/WidgetBuilder";
export { pointsText as formatPoints } from "./change-text";
export {
	type ClientOptions,
	createDashboardsClient,
	type DashboardsClient,
	DashboardsError,
	type DashboardsErrorCode,
	type DashboardsServer,
	type NotePlace,
	type NoteSaved,
	type NoteWrite,
	type TypedCall,
} from "./client";
export { isValue } from "./columns";
export {
	type Components,
	type DashboardRead,
	DashboardsProvider,
	type DashboardsProviderProps,
	type LinkComponent,
	type LinkProps,
	type RecordFind,
	type RecordToolsProps,
	type RecordValueProps,
	type ServedTiles,
	type TileActionsMenuProps,
	type TileMarkProps,
	type TileMenuProps,
	useDashboards,
	type ValueIconProps,
} from "./context";
export {
	type AddWidgetProps,
	Dashboard,
	type DashboardHeaderProps,
	type DashboardProps,
} from "./Dashboard";
export { DashboardList, type DashboardListProps } from "./DashboardList";
export {
	type Attempt,
	type DraftClosed,
	type DraftEditor,
	type DraftStatus,
	useDraft,
} from "./draft";
export type { DashboardDrillProps, DrillEvent } from "./drill/board";
export { DashboardTile, type DashboardTileProps } from "./drill/DashboardTile";
export type { DrillPanelProps } from "./drill/DrillPanel";
export type { ItemHelpers, ItemOptions } from "./drill/Items";
export type { ItemFor } from "./drill/item-type";
export { DrillPanel } from "./drill/lazy";
export type { DrillMarkProps, TileDrill } from "./drill/props";
export { type DrillChange, type DrillHistory, drillFrom } from "./drill/state";
export { type DrillController, type DrillOptions, useDrill } from "./drill/useDrill";
export { type DrillMessages, ENGLISH_DRILL } from "./drill/words";
export {
	type BuilderChoice,
	type BuilderOptions,
	Explore,
	WidgetBuilder,
	type WidgetPageProps,
} from "./Editing";
export { type EditMessages, ENGLISH_EDIT } from "./edit-words";
export {
	DashboardEditors,
	type EditorActions,
	type EditorState,
	type Edits,
	type Saving,
	useDashboardEditor,
} from "./editor";
export type { ExploredFrom, ExploreProps } from "./explore/Explore";
export type { OpenDashboard } from "./explore/useAdd";
export { ENGLISH_EXPLORE, type ExploreMessages } from "./explore/words";
export type { OnExplore } from "./explore-action";
export { csvOf, exportRows } from "./export/csv";
export { downloadCsv } from "./export/download";
export {
	ENGLISH_FILTERS,
	FilterBar,
	type FilterBarOptions,
	type FilterBarProps,
	type FilterIcon,
	type FilterWords,
	fieldOf,
	filterRules,
	Popover,
	useControlValues,
	useFilterFields,
} from "./FilterBar";
export {
	formatBucket,
	formatCell,
	formatInstant,
	formatInstantAt,
	formatTick,
	plotValue,
} from "./format";
export { formatPeriod } from "./format-time";
export { formatHeadline } from "./headline";
export type {
	AnyKind,
	ColumnType,
	EditorProps,
	Frame,
	KindView,
	OwnAnswer,
	OwnColumn,
	OwnData,
	OwnReady,
	OwnRequest,
	OwnRows,
	OwnTileProps,
	OwnViewParts,
	Ready,
	SortBy,
	TileColumn,
	TileData,
	TileEditing,
	TileProps,
	TileRow,
	Update,
	Value,
	ViewParts,
} from "./kinds/types";
export { kindView } from "./kinds/view";
export { levelReading, sameReading } from "./level-reading";
export type { LocalCheck, LocalMismatch, LocalOptions } from "./local-tiles";
export { type CellFormat, type ChartKind, ENGLISH, type Messages } from "./messages";
export {
	type DashboardMotion,
	type MotionMode,
	type MotionSettings,
	useDashboardMotion,
} from "./motion";
export { ChangeList, Panel } from "./Panel";
export { EditBar, HistoryPanel, ReviewPanel, StepsPanel, VersionBar } from "./Parts";
export type {
	CheckboxProps,
	InputProps,
	PopoverProps,
	SelectItem,
	SelectProps,
	TextareaProps,
} from "./primitives";
export type { ClientSchemas } from "./read";
export { answerIds } from "./renderers/entries";
export {
	BUILTIN_RENDERERS,
	// oxlint-disable-next-line typescript/no-deprecated -- it works for one more release
	drawsItself,
	fitted,
	headlineColumn,
	headlineText,
	NumberTile,
	numberTarget,
	TableTile,
	type TileRenderer,
	type TileRendererProps,
} from "./renderers/index";
export { type ListDisplay, ListTile } from "./renderers/list";
export type { Target as NumberTarget } from "./renderers/number-target";
export { beforeOf } from "./renderers/table-over";
export { type Moved, type Review, useReview } from "./review";
export { ENGLISH_REVIEW, type ReviewMessages } from "./review-words";
export { Roving } from "./roving";
export { useSaysDates } from "./says-dates";
export { SeriesSlotsContext } from "./scope";
export {
	type Drawn,
	lastBucketOpen,
	OTHER_KEY,
	type Point,
	type Series,
	splitKey,
	splitSlot,
	toSeries,
	valueColumns,
} from "./series";
export { pointCell, pointText, rowAt } from "./series-points";
export { chartColors, type SeriesSlots, type SplitSeries, seriesSlots } from "./series-slots";
export { type DashboardShell, useBoardShell } from "./shell";
export { Tile } from "./Tile";
export type { ColumnMenuProps } from "./table/ColumnMenu";
export type { ColumnChange, ColumnDrag, ColumnEdit } from "./table/edit";
export { ColumnMenu, MenuStep, QueryColumn } from "./table/lazy";
export { type Table, type TableColumn, useTable } from "./table/useTable";
export type { TileAction } from "./tile-actions";
export type { TileError } from "./tile-boundary";
// oxlint-disable-next-line typescript/no-deprecated -- it works for one more release
export { firstVisibleTiles } from "./tile-priority";
// oxlint-disable-next-line typescript/no-deprecated -- it works for one more release
export { withQueries } from "./tile-queries";
export { tapOpens, useTapPreview } from "./touch";
// The layers <Dashboard> is made of, for a view of a host's own: the dashboard and its
// current version, its tiles as they stream in, and the whole board (view, draft, review, panels).
export { useBoard } from "./useBoard";
export { useDashboard } from "./useDashboard";
export type { MadeWidget } from "./useEditing";
export { useTiles } from "./useTiles";
export type { ViewChange } from "./view";

/**
 * Register your server to type drill items by source:
 * `declare module "derive-dashboards/react" { interface Register { server: typeof dashboards } }`.
 * Then `item.source === "order"` narrows `item.key` to the order key's columns.
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
// biome-ignore lint/suspicious/noEmptyInterface: a host fills it in by module augmentation.
export interface Register {}

/** A drill item, typed from the registered server's model, or a plain `DrillItem` without one. */
export type Item = Register extends { server: infer S } ? ItemsOf<S> : DrillItem;
