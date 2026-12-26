import type { At } from "../document/clashes";
import type { Command, CommandBody, Doc } from "../document/types";
import type { Slice } from "../local/slice";
import type { Unfit } from "../local/unfit";
import type { Model } from "../model/types";
import type { CompositionPolicy } from "../query/compose";
import type { Calendar, Cell, Picks, WireQuery } from "../query/types";
import type { Receipt, RecordColumn, Result, ResultColumn } from "../result/types";
import type { AnswerDrill, DrillAnswer, DrillBody } from "./drill-api";
import type { Issue, Primitive } from "./primitives";
import type { Draft, EditSteps, Preview, Published, VersionEntry } from "./store";

/** The HTTP contract between the handler and its clients. */

export type ApiError = { code: string; message: string };

/** A member a viewer may use: never a table, column or expression. */
export type MetaMember = {
	id: string;
	label: string;
	/** Other names a builder's search finds it by (the model's `aliases`); never shown. */
	aliases?: readonly string[];
	type: "string" | "number" | "boolean" | "time" | "int" | "decimal";
	/** A static list of values, or "lookup" when `/meta/values` lists them. */
	values?: readonly Primitive[] | "lookup";
	/** On a measure: how it aggregates ("count", "sum", "ratio" and so on) and its unit. */
	aggregate?: string;
	unit?: string;
	/**
	 * On a measure the model gives one: the thing it is a statistic of, and which statistic
	 * (`MeasureDef.quantity`). A builder lists the measures of one thing as one, with a choice.
	 */
	quantity?: { label: string; statistic: string };
	/** On a dimension: the tone of each value, from the model's hints. */
	tones?: Readonly<Record<string, "positive" | "negative" | "warning" | "neutral">>;
	/** On a number dimension: its bucket edges, ascending, from the model's hints. */
	buckets?: readonly number[];
	/** On a dimension the model labels: values are ids, each shown by its label (`labels`). */
	labelled?: true;
	/**
	 * On a dimension the model keeps out of Breakdown (`drill: false`): no field to split by, so
	 * a builder's Group by offers it neither. It still filters.
	 */
	drill?: false;
	/** On a dimension whose values have no total that adds up (`total: false`): none is asked by it. */
	total?: false;
	/**
	 * The parameters a query gives this member beside its id (the model's `params`): a builder
	 * offers the member only where it can ask for them.
	 */
	params?: Readonly<Record<string, "string" | "number" | "boolean">>;
};

/** A join a query can group by: `<source>.<join>.<dimension>` names a dimension of `source`. */
export type MetaJoin = { name: string; label: string; source: string };

export type MetaResponse = {
	sources: {
		name: string;
		label: string;
		/** What the source holds, in a sentence, where the model says (`SourceDef.description`). */
		description?: string;
		/** Fully qualified default date dimension, when visible to the viewer. */
		defaultTime?: string;
		measures: MetaMember[];
		dimensions: MetaMember[];
		/** Joins to one row each (many to one), whose dimensions a query can group and filter by. */
		joins: MetaJoin[];
	}[];
};

export type DashboardListResponse = {
	/** `unpublished`: the caller's own new dashboard, which only they see until they publish it. */
	dashboards: {
		id: string;
		title: string;
		/** What the dashboard shows, in a sentence, when it has one. */
		description?: string;
		version: number;
		unpublished?: true;
	}[];
	/** Whether this viewer may make a new dashboard: `edit` on the tenant, and a store. */
	can: { create: boolean };
};

export type DashboardResponse = {
	id: string;
	version: number;
	/** The dashboard as saved: what is edited. */
	document: Doc;
	/** The dashboard as this viewer reads it, when the host fills it in (`resolveDocument`). */
	shown?: Doc;
	/** What this viewer may do: edit opens a draft (only with a store); manage changes the lock. */
	can: { edit: boolean; manage: boolean };
	/** The caller's own new dashboard, served from their draft until its first publish. */
	unpublished?: true;
	/** The caller has an open draft of it, waiting to be resumed. */
	hasDraft?: true;
	/** This server takes a tiles request in two parts (`TilesRequest.after`). */
	tilesAfter?: true;
};

/** The viewer's open draft of a dashboard. */
export type DraftResponse = Draft & {
	/** This server accepts an expected generation with draft writes. */
	guardedDraftWrites?: true;
};

/** A publish: the new version, and the newer version it was replayed on, if any. */
export type PublishResponse = Published;

/** A page of a member's or control's values, in code-point order. */
export type ValuesResponse = {
	values: Primitive[];
	more: boolean;
	/** For a member the model labels: the label of each value in `values`, and of no other. */
	labels?: Readonly<Record<string, string>>;
};

/**
 * A page of the rows behind a tile or a query: its columns and rows, and when more follow,
 * `next`, an opaque cursor that asks for the page after it (`after`).
 */
export type RecordsResponse = { columns: RecordColumn[]; rows: Cell[][]; next?: string };

/** A free query's answer. */
export type QueryAnswer = Result & { unreadable?: true; drill?: AnswerDrill };

/** One line of the `/query/batch` stream, as `/dashboards/tiles` streams tiles. */
export type QueryLine =
	| { i: number; ok: true; result: QueryAnswer }
	| { i: number; ok: false; error: ApiError }
	| { done: true };

export type ValidateResponse = { issues: Issue[] };

export type TileRequest = { widgetId: string; query?: string };

/** Maximum tile references accepted in one streamed HTTP request. */
export const MAX_TILES_PER_REQUEST = 50;

/** The tiles of a request's `after` that start together: few, and near enough to share a read. */
export const AFTER_TOGETHER = 3;

export type TilesRequest = {
	dashboardId: string;
	/** The version the client is showing: a newer current version refuses each tile with VERSION_CONFLICT. */
	version?: number;
	tiles: readonly TileRequest[];
	/**
	 * Tiles to read in the same request once those in `tiles` leave room, `AFTER_TOGETHER` at a
	 * time: what is below the screen, say. Its lines count on from those of `tiles`.
	 */
	after?: readonly TileRequest[];
	picks?: Picks;
	/** Run the caller's open draft instead of the published version; needs `edit`. */
	draft?: true;
	/** Run against what publishing the viewer's draft would make now (`/dashboards/draft/preview`). */
	merged?: true;
	/** Run against an earlier published version, for a preview of it: needs `edit`. */
	at?: number;
};

/**
 * One tile's answer. Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`, described by
 * `columns`; the receipt says what was read, under which filter, and how fresh it is.
 */
export type TileAnswer = Result & {
	widgetId: string;
	/** The viewer can read no row of this tile's source. */
	unreadable?: true;
	/** What a click on a row sends to drill into it; absent where drilling is off. */
	drill?: AnswerDrill;
	/** The answers of the widget's `display.compareQueries`, by the query's name, in that order. */
	comparisonSeries?: readonly { query: string; answer: TileAnswer }[];
};

/** One tile's answer, or why it was refused; the other tiles still answer. */
export type TileResult = TileAnswer | { widgetId: string; error: ApiError };

/**
 * One line of the `/dashboards/tiles` stream. Tiles answer in the order they finish; `i` is the
 * tile's index in the request. A tile that fails is a line too, with its refusal's code or, for
 * a failure nobody expected, `INTERNAL`: it never ends the stream. The last line is
 * `{ done: true }`; a stream that ends without it was cut off.
 */
export type TileLine =
	| { i: number; ok: true; result: TileAnswer }
	| { i: number; ok: false; error: ApiError }
	| { done: true };

/** The tiles of a tab a client asks slices for, as `/dashboards/tiles` names a dashboard and its picks. */
export type SlicesBody = {
	dashboardId: string;
	version?: number;
	widgets: readonly string[];
	picks?: Picks;
};

/** One slice as read for a client: its rows, its fields' value labels, its receipt; or why it was refused. */
export type SliceRead =
	| {
			slice: Slice;
			/** `[day, ...fields, ...columns]`, a day as its label: plain cells, no total or Other. */
			rows: readonly (readonly Cell[])[];
			/** Each field's value labels, by member, where the model names its values. */
			labels: Readonly<Record<string, Readonly<Record<string, string>>>>;
			receipt: Receipt;
	  }
	| { slice: Slice; error: ApiError };

/** A tab's slices, the tiles each answers with their columns, and the model a client answers them with. */
export type SlicesResponse = {
	slices: readonly SliceRead[];
	tiles: readonly (
		| {
				widgetId: string;
				slice: number;
				columns: readonly ResultColumn[];
				/** Filter controls whose pick a client cannot apply to this tile: with one picked, the server answers it. */
				unheld?: readonly string[];
				/** The server issues this tile no drill (drilling is off, or its source or a measure is kept out). */
				drills?: false;
		  }
		| {
				widgetId: string;
				/** Why the server answers it (`Unfit`). */
				unfit: Unfit;
				/** The server's only under these picks: with others, a client may answer it once it reads slices for them. */
				picked?: true;
		  }
	)[];
	/** The members the slices hold and read (`localModel`): nothing a viewer could not read already. */
	model: Model;
	calendar: Calendar;
	/** The instant the slices were read at: a range that ends now ends here (`localTile`'s `now`). */
	now: string;
	/** How the server composes a tile (`DashOptions.compose`, without its code), so a client's answer is the server's. */
	policy?: Omit<CompositionPolicy, "required">;
	/** The most rows one answer returns (`query.maxRows`): a local answer is cut there too. */
	maxRows: number;
	/**
	 * The slices' fields the viewer may filter on themselves (a `filters` pick), as the server
	 * asks a free question: a pick naming another is the server's to answer, or refuse.
	 */
	filterable: readonly string[];
};

/**
 * A tab to open with its dashboard, when who asks does not know its tiles yet: the document's
 * first unless named, its first `first` widgets in reading order, and then `after` more.
 */
export type OpenTab = { id?: string; first: number; after?: number };

/**
 * One request that opens a dashboard (`/dashboards/open`): its document, and what else is asked
 * for with it. Each part answers exactly what its own endpoint would: the same access, the same
 * refusal. Asked for on its own, `dashboardId` opens the document alone.
 */
export type OpenRequest = {
	dashboardId: string;
	picks?: Picks;
	/** The tiles to read, when they are known; else `tab`. */
	tiles?: readonly TileRequest[];
	after?: readonly TileRequest[];
	tab?: OpenTab;
	/** Other endpoints a board reads beside its dashboard, by path: "/meta", "/notes/list". */
	beside?: readonly string[];
};

/** What an opening opened, on its first line: what was asked, so a reader knows what the rest answers. */
export type Opened = {
	/** The context header the request carried, as sent; null with none. */
	context: string | null;
	picks: Picks;
	/** The tiles the lines that follow answer, by place; none where only the document was opened. */
	tiles: readonly TileRequest[];
	/** The endpoints read beside it, by path: each has a line of its own. */
	beside: readonly string[];
	dashboard: DashboardResponse;
};

/**
 * One line of the `/dashboards/open` stream: what was opened, first; then, in the order they
 * finish, each tile as `/dashboards/tiles` sends it and each endpoint asked for beside.
 */
export type OpenLine =
	| { opened: Opened }
	| { beside: string; ok: true; result: unknown }
	| { beside: string; ok: false; error: ApiError }
	| TileLine;

/**
 * The library's own endpoints a client calls with one JSON answer, by path: the body each takes
 * (`undefined` for a GET) and the answer it gives. The one statement of the wire: the server's
 * endpoints are checked against it by a type test, and the React client's methods are written
 * from it, so the two cannot drift. A plugin's endpoints are typed from the server instead.
 */
export type CoreContract = {
	"/meta": { body: undefined; answer: MetaResponse };
	/** JSON Schemas of an edit command, a free query and filter picks, for an agent's tools. */
	"/meta/schemas": {
		body: undefined;
		answer: {
			/** Chart IDs the target host draws. Omitted when its installed chart support is unknown. */
			rendererKinds?: readonly string[];
			command: Record<string, unknown>;
			query: Record<string, unknown>;
			picks: Record<string, unknown>;
			display: Record<string, Record<string, unknown>>;
			/** Each endpoint's body, by path, so an agent makes one tool per endpoint. */
			bodies: Record<string, Record<string, unknown>>;
		};
	};
	"/meta/values": {
		body: { member: string; search?: string; keys?: readonly string[]; limit?: number };
		answer: ValuesResponse;
	};
	"/dashboards/list": { body: undefined; answer: DashboardListResponse };
	"/dashboards/get": { body: { dashboardId: string }; answer: DashboardResponse };
	"/dashboards/control-values": {
		body: {
			dashboardId: string;
			controlId: string;
			search?: string;
			/** Only these values: a pick read back with its labels. */
			keys?: readonly string[];
			limit?: number;
		};
		answer: ValuesResponse;
	};
	"/dashboards/records": {
		body: {
			dashboardId: string;
			widgetId: string;
			picks?: Picks;
			/** The `next` of the page before: this page starts after its last row. */
			after?: string;
			limit?: number;
			draft?: true;
			merged?: true;
			at?: number;
		};
		answer: RecordsResponse;
	};
	/**
	 * What a client needs to answer a tab's tiles itself under the viewer's picks: each slice's
	 * rows, read under the viewer's access as a tile is, and the tiles each answers.
	 */
	"/dashboards/slices": { body: SlicesBody; answer: SlicesResponse };
	/** The rows behind a mark of a tile: broken down, over time, or as its items. */
	"/dashboards/drill": { body: DrillBody; answer: DrillAnswer };
	"/query/run": { body: { query: WireQuery }; answer: QueryAnswer };
	/** The rows behind a mark of a free query, as `/dashboards/drill`. */
	"/query/drill": { body: DrillBody; answer: DrillAnswer };
	"/dashboards/draft/start": {
		/** `forPerson`: an agent opens the draft of the person it acts for, not one of its own. */
		body: { dashboardId: string; forPerson?: true };
		answer: DraftResponse;
	};
	/** The steps Undo can take back: of the open draft, or of the caller's last publish. */
	"/dashboards/draft/steps": {
		body: { dashboardId: string; forPerson?: true };
		answer: EditSteps;
	};
	"/dashboards/new": {
		body: { title: string; requestId?: string; from?: { dashboardId: string; version: number } };
		answer: DraftResponse;
	};
	"/dashboards/draft/apply": {
		body: {
			dashboardId: string;
			expectedGeneration?: number;
			expectedRevision: number;
			forPerson?: true;
			commands: readonly Command[];
		};
		answer: { draft: DraftResponse; acknowledged: readonly string[] };
	};
	"/dashboards/draft/undo": {
		body: {
			dashboardId: string;
			expectedGeneration?: number;
			expectedRevision: number;
			count?: number;
			published?: number;
		};
		answer: { draft: DraftResponse; undone: readonly CommandBody[] };
	};
	"/dashboards/draft/preview": { body: { dashboardId: string }; answer: Preview };
	"/dashboards/draft/rebase": {
		body: {
			dashboardId: string;
			expectedGeneration?: number;
			expectedRevision: number;
			head: number;
			drop?: readonly string[];
			restore?: readonly string[];
			theirs?: readonly At[];
		};
		answer: DraftResponse;
	};
	"/dashboards/draft/publish": {
		body: {
			dashboardId: string;
			expectedGeneration?: number;
			expectedRevision: number;
			requestId: string;
			head: number;
		};
		answer: PublishResponse;
	};
	"/dashboards/draft/discard": {
		body: { dashboardId: string; expectedGeneration?: number; expectedRevision: number };
		answer: { discarded: true; removed: boolean };
	};
	"/dashboards/versions": {
		body: { dashboardId: string; before?: number };
		/** A page, newest first; `next` is the `before` that asks for the page after it. */
		answer: { versions: VersionEntry[]; next?: number };
	};
	"/dashboards/version": {
		body: { dashboardId: string; version: number };
		answer: { version: number; document: Doc };
	};
	"/dashboards/restore": {
		body: { dashboardId: string; version: number; requestId: string };
		answer: PublishResponse;
	};
	/** Deletes a dashboard for everyone: it leaves every list, and open drafts of it close. Needs `manage`. */
	"/dashboards/archive": {
		body: { dashboardId: string };
		answer: { archived: true };
	};
};

/**
 * The fingerprint of the answer shapes that releases share. The server sends it as
 * `dd-contract`. A client refuses a different fingerprint. The contract test names
 * the additive optional fields that older readers already accept and excludes them
 * from its hash.
 */
export const CONTRACT_VERSION = "21937ce2630908d7";
