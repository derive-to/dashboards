export {
	arrangeCommands,
	duplicateCommands,
	edgeMoved,
	flowed,
	inColumns,
	insertedBelow,
	layoutRows,
	placedBeside,
	rowEvened,
	rowPlaced,
	rowsMoved,
	stackedUnder,
	toTabCommands,
	widened,
} from "./arranging";
export { commandsBetween, widgetEdits } from "./between";
export { type At, type Clash, clashesOf, takeTheirs } from "./clashes";
export {
	COLUMN_LEAST,
	COLUMN_MOST,
	type ColumnSetting,
	type ColumnSettings,
	columnBeside,
	columnMovedTo,
	columnSet,
	isColumnSetting,
	type Placeable,
	type PlacedColumn,
	placedColumns,
} from "./columns";
export { controlFieldIssues, controlFieldOffers } from "./control-fields";
export {
	type Change,
	changedWidget,
	diffDocs,
	markShifted,
	type Placement,
	placementOf,
	type ScopePart,
	WIDGET_PARTS,
	type WidgetPart,
	widgetDiff,
} from "./diff";
export {
	type ComparisonFields,
	DISPLAY_OPTIONS,
	type DisplayKind,
	type DisplayOf,
	type DisplayOptionName,
	displayOf,
	displayOptionsOf,
	isRecord,
	type OptionType,
	SHARED_OPTIONS,
	type SharedDisplay,
	sharedDisplay,
} from "./display";
export { type ByQuery, comparisonsByQuery } from "./display-comparisons";
export { entriesNamed, namesValues, refusedDisplayOptions } from "./display-entries";
export { documentDisplayIssues, editedDisplayIssues } from "./display-validation";
export { encodeExplore } from "./explore-link";
export { extOfWidget } from "./ext";
export {
	closeGaps,
	closeGapsCommands,
	DESCRIPTION_MOST,
	freeSpot,
	type Gap,
	GRID_COLUMNS,
	layoutGaps,
	placeItem,
	TITLE_MOST,
} from "./layout";
export { normalDoc } from "./normal";
export { fitting, queriesRead, tilesToOpen } from "./opening";
export { editRecord, type RecordEdit, recordEdits } from "./record-edit";
export { lockChanged, type Outcome, reduce, reduceAll } from "./reduce";
export { commandWidget, type Recorded, type Replayed, replay } from "./replay";
export { readingOrder, stepCommands } from "./stacked";
export {
	type Command,
	type CommandBody,
	type CommandId,
	type Display,
	type Doc,
	emptyDoc,
	type LayoutItem,
	newDoc,
	type Scope,
	type Tab,
	type TabId,
	type Widget,
	type WidgetId,
} from "./types";
export {
	type EncodeOptions,
	encodeView,
	VIEW_PREFIX,
	type ViewState,
	viewFor,
	withView,
} from "./view";
export { smallestFor, viewLayout } from "./view-layout";
