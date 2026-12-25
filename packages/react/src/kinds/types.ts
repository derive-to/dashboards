import type {
	Control,
	DateRange,
	Doc,
	Issue,
	KindQueries,
	Note,
	OptionsInputOf,
	OptionsOf,
	Picks,
	QueriesOf,
	Scope,
	StoredQuery,
	TileAnswer,
	WidgetKind,
	WrittenAs,
} from "@derive-to/dashboards-core";
import type { ComponentType, ReactNode } from "react";
import type { LinkComponent } from "../context";
import type { DrillMarkProps, TileDrill } from "../drill/props";
import type { Messages } from "../messages";
import type { SeriesSlots } from "../series-slots";

// What a kind's view is given and gives: the browser's half of a component of a dashboard. Its
// other half (`defineKind`) says what its options are and what it asks for, with no React in it.

/** What a column holds, in the words a header's menu is made from. */
export type ColumnType = "text" | "number" | "duration" | "time" | "yes-no";

/** A value with nothing written round it: what a row says of a column. */
export type Value = string | number | boolean | null;

/** A column of a tile's rows, by the id the widget's query gives its entry. */
export type TileColumn = {
	id: string;
	label: string;
	type: ColumnType;
	/** A group the rows are split by, or a measure of them; unsaid of a tile's own rows, unless it says. */
	part?: "group" | "measure";
	/** Whether rows can be ordered by it: by `Ready.sort` where there is one, else here, by `useTable`. */
	sortable: boolean;
};

/** One row of a tile: its values by column, as they are and as the library writes them. */
export type TileRow = {
	id: string;
	value: (column: string) => Value;
	/** With `as`, its numbers written to those decimal places, or in that unit. */
	text: (column: string, as?: WrittenAs) => string;
	/**
	 * What an element spreads to open what is behind it: the records of a measure, or the row
	 * itself where the tile brings its own rows. Undefined where nothing opens.
	 */
	mark: (column?: string) => DrillMarkProps | undefined;
};

/** Which column rows are ordered by, and which way. */
export type SortBy = { id: string; way: "ascending" | "descending" };

/** Rows ready to draw, a query's or a tile's own. No rows is an answer too. */
type ReadyRows = {
	state: "ready";
	columns: readonly TileColumn[];
	rows: readonly TileRow[];
	/** The row that adds the others up, where the query asks for one. */
	total?: TileRow;
	/** How many rows there are in all, where that is known and more than are here. */
	count?: number;
	/** The rows shown are to an earlier question: the next are on their way. */
	updating?: true;
	/** Reads the rows after these. */
	more?: () => void;
	/**
	 * How the rows are ordered, and how to ask for another order of all of them: of rows a tile
	 * reads itself. `useTable` orders the rows of a query's answer that came.
	 */
	sorted?: SortBy | undefined;
	sort?: (by: SortBy | undefined) => void;
};

/** A query's answer, ready to draw. */
export type Ready = ReadyRows & {
	/** The same rows as the library's own renderers read them, to hand to one of those. */
	answer: TileAnswer;
	/** What the widget stores as this question, to set one beside another. */
	query?: StoredQuery;
};

/** Rows as an answer has them, that no query asked for: there is no receipt of how they were read. */
export type OwnAnswer = Omit<TileAnswer, "receipt">;

/** A tile's own rows, ready to draw. */
export type OwnReady = ReadyRows & { answer: OwnAnswer };

/** What a query a kind can be drawn without came to. */
export type TileData =
	| { state: "none" }
	| { state: "loading" }
	| Ready
	| { state: "failed"; error: { code: string; message: string } };

/** What each query of a kind came to: one it needs is ready whenever its tile is drawn. */
type SlotData<Queries extends KindQueries> = {
	readonly [Slot in keyof Queries]: Queries[Slot] extends "required" ? Ready : TileData;
};

/** The options that may be left out: what `remove` takes. */
type OptionalKey<O> = {
	[K in keyof O]-?: Partial<Pick<O, K>> extends Pick<O, K> ? K : never;
}[keyof O];

/** Changes a widget's options, one by one: what is not named stays, and null is a value. */
export type Update<O> = (
	set: Partial<O>,
	how?: {
		remove?: readonly OptionalKey<O>[];
		/** Changes of one name made one after another are one step to undo: a run of typing. */
		step?: string;
	},
) => void;

/** A tile being edited on the dashboard. Absent when the dashboard is only read. */
export type TileEditing<O> = {
	/** The person is in this tile. */
	active: boolean;
	activate: () => void;
	/** Leaves the tile, what was typed sent. */
	done: () => void;
	update: Update<O>;
};

/** What the page around a tile gives it, whatever its kind. */
export type Frame = {
	widgetId: string;
	/** The dashboard it is on (`useDashboardEditor` takes it); none in a preview of a tile alone. */
	dashboardId?: string;
	title: string;
	locale?: string;
	/** The provider's `percentPlaces`. */
	percentPlaces?: number;
	messages: Messages;
	/** The zone the dashboard's days are cut in. */
	timeZone?: string;
	drill?: TileDrill;
	link?: LinkComponent;
	slots?: SeriesSlots;
	notes?: readonly Note[];
	/** The tile is as tall as what it holds (`TileRendererProps.fit`). */
	fit?: boolean;
};

/** The host's context a kind was defined with. */
type KindContext<K> = K extends WidgetKind<string, infer _S, infer _Q, infer C> ? C : never;

type Common<K extends AnyKind> = Frame & {
	/** Checked, brought up to date, defaults filled in. */
	options: OptionsOf<K>;
	/** The provider's `context`. */
	context: KindContext<K>;
	editing?: TileEditing<OptionsInputOf<K>>;
};

export type TileProps<K extends AnyKind> = Common<K> & { data: SlotData<QueriesOf<K>> };
/** A tile that brings its own rows (`useData`). */
export type OwnTileProps<K extends AnyKind> = Common<K> & { data: { own: OwnReady } };

/** What a page for one widget gives its editor. The page has the title, Save and Cancel. */
export type EditorProps<K extends AnyKind> = {
	/** With `issues`, what was typed is in it as it was typed, over the last that fitted. */
	options: OptionsOf<K>;
	/** What does not fit of what was typed, by option. The page says each, and saves once there is none. */
	issues?: readonly Issue[];
	update: Update<OptionsInputOf<K>>;
	queries: Readonly<Partial<Record<Extract<keyof QueriesOf<K>, string>, StoredQuery>>>;
	setQuery: (name: Extract<keyof QueriesOf<K>, string>, query: StoredQuery) => void;
	removeQuery: (name: Extract<keyof QueriesOf<K>, string>) => void;
	scope: Scope;
	context: KindContext<K>;
	messages: Messages;
	locale?: string;
	/** The provider's `percentPlaces`. */
	percentPlaces?: number;
};

/** What a tile's own rows are asked for: all they depend on, as one key and in parts. */
export type OwnRequest = {
	/** Changes when anything here does. Give it back as `for`, so a late answer is known as one. */
	key: string;
	dashboardId: string | undefined;
	/** The dashboard's filters and dates; a date the viewer picked is in it already. */
	scope: Scope;
	dateRange: DateRange | undefined;
	controls: readonly Control[];
	picks: Picks;
	sort: SortBy | undefined;
};

export type OwnColumn = Pick<TileColumn, "id" | "label" | "type"> &
	Partial<Pick<TileColumn, "part" | "sortable">>;

export type OwnRows = {
	/** The `key` of the request these answer. */
	for: string;
	columns: readonly OwnColumn[];
	rows: readonly { id: string; cells: Readonly<Record<string, Value>>; open?: () => void }[];
	count?: number;
	more?: () => void;
	/** Every row as a file's lines, headings first; without it a file holds the rows shown. */
	csv?: () => Promise<string[][]>;
};

export type OwnData =
	| { state: "loading"; before?: OwnRows }
	| { state: "ready"; rows: OwnRows }
	| { state: "failed"; error: { message: string }; retry?: () => void };

/** A kind whatever its options, queries and context. */
export type AnyKind = WidgetKind;

type Shown<K extends AnyKind> = {
	/** A page of its own to edit one in, where a tile is too small. Loaded when it is first opened. */
	Editor?: ComponentType<EditorProps<K>>;
	icon?: ReactNode;
};

/** How a kind is drawn from what its queries answer. */
export type ViewParts<K extends AnyKind> = Shown<K> & {
	Tile: ComponentType<TileProps<K>>;
	useData?: undefined;
};

/** A kind that asks for no query: the only one that reads rows of its own. */
export type AsksNothing<K extends AnyKind> = [keyof QueriesOf<K>] extends [never] ? K : never;

/** How a kind that asks for nothing is drawn from rows it reads itself. */
export type OwnViewParts<K extends AnyKind> = Shown<K> & {
	Tile: ComponentType<OwnTileProps<K>>;
	/** A hook: the rows a request asks for, however the host reads them. */
	useData: (at: { options: OptionsOf<K>; request: OwnRequest; context: KindContext<K> }) => OwnData;
};

/** A kind and how it is drawn, as a provider takes it (`kindView`). */
export type KindView = {
	readonly kind: AnyKind;
	readonly Tile: ComponentType<
		Common<AnyKind> & { data: Readonly<Record<string, TileData | OwnReady>> }
	>;
	readonly Editor?: ComponentType<EditorProps<AnyKind>>;
	readonly useData?: OwnViewParts<AnyKind>["useData"];
	readonly icon?: ReactNode;
};

/** What of a dashboard a tile's own rows depend on. */
export type BoardFacts = Pick<Doc, "scope" | "controls"> & { dashboardId: string; picks: Picks };
