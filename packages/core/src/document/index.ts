export { controlFieldIssues, controlFieldOffers } from "./control-fields";
export {
	type Change,
	changedWidget,
	diffDocs,
	markShifted,
	type Placement,
	placementOf,
	type WidgetPart,
	widgetDiff,
	widgetEdits,
} from "./diff";
export {
	type ComparisonFields,
	DISPLAY_OPTIONS,
	type DisplayKind,
	type DisplayOf,
	type DisplayOptionName,
	displayOf,
	displayOptionsOf,
	type OptionType,
	SHARED_OPTIONS,
	type SharedDisplay,
	sharedDisplay,
} from "./display";
export { type ByQuery, comparisonsByQuery } from "./display-comparisons";
export { bindDisplay, entriesNamed, namesValues, refusedDisplayOptions } from "./display-entries";
export {
	documentDisplayIssues,
	editedDisplayIssues,
	widgetDisplayIssues,
} from "./display-validation";
export { encodeExplore } from "./explore-link";
export {
	closeGaps,
	closeGapsCommands,
	compact as compactLayout,
	DESCRIPTION_MOST,
	freeSpot,
	type Gap,
	GRID_COLUMNS,
	layoutGaps,
	packInto,
	placeItem,
	TITLE_MOST,
} from "./layout";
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
