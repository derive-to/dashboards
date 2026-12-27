import {
	type DateRange,
	displayOf,
	type EntryId,
	parseMemberId,
	type StoredFormulaNode,
	type StoredQuery,
	type Widget,
} from "@derive-to/dashboards-core";
import { type Display, isTypedFigure, keepsOthers, pruned } from "./display";
import { timedFor } from "./kind-needs";
import { fittingTitle, type Meta, sourceIn } from "./labels";

/**
 * What the widget builder edits: a widget's kind and title and its one stored query. Every
 * change is a plain function from state to state, so the builder's rules are tested without a
 * browser and an agent can drive the same functions.
 */
export type BuilderState = {
	title: string;
	/** Until the person types a title, it follows what the widget shows. */
	titleSet: boolean;
	kind: string;
	/** Until the person picks a kind, it follows the query: number, line, bar or table. */
	kindSet: boolean;
	/** Undefined until the first measure: the measure decides the source. */
	query: StoredQuery | undefined;
	/** The line under the title that says what the tile shows; undefined when it has none. */
	description?: string;
	/**
	 * The dates a query starts on when its source has a time field: the dashboard's, so a new
	 * widget reads what the tiles around it read. The last 7 days where none is given.
	 */
	startRange?: DateRange;
	/**
	 * How the tile looks (`display`): the opened widget's, with the options the builder edits set
	 * or cleared here. Kept valid as the query and the kind change. Undefined until one is set.
	 */
	display?: Display;
	/** Calcs the last change removed because they no longer fit, by name; cleared by the next. */
	removed?: readonly string[];
	/**
	 * The display options the last change cleared because the query or the kind no longer takes
	 * them, by option name; cleared by the next change.
	 */
	dropped?: readonly string[];
	/**
	 * The widget it opened, when it edits one: what the builder does not edit (other named
	 * queries, a plugin's own fields) is saved back as it was.
	 */
	base?: Widget;
	/**
	 * While kinds are tried on one after another: the state before the first of them, and what the
	 * last pick made of its query and display. Any other change to those ends it (`pickKind`).
	 */
	tried?: {
		from: BuilderState;
		query: StoredQuery | undefined;
		display: Display | undefined;
	};
};

/** A new widget's range: the last 7 days, today included. */
export const DEFAULT_RANGE: DateRange = { last: 7, unit: "day", includeCurrent: true };

export function emptyBuilder(widget?: Widget, startRange?: DateRange): BuilderState {
	const query = widget?.queries.main;
	const start = startRange === undefined ? {} : { startRange };
	if (widget === undefined || query === undefined)
		return {
			title: "",
			titleSet: false,
			kind: "number",
			kindSet: false,
			query: undefined,
			...start,
		};
	return {
		title: widget.title,
		titleSet: true,
		kind: widget.kind,
		kindSet: true,
		query,
		...(widget.description === undefined ? {} : { description: widget.description }),
		...(widget.display === undefined ? {} : { display: widget.display }),
		base: widget,
		...start,
	};
}

/** The fields every widget has; anything else on one is a host's or a plugin's own. */
const WIDGET_FIELDS = new Set(["kind", "title", "description", "queries", "display"]);

/** What the builder keeps but does not edit: display options it does not offer, other queries, host fields. */
export function keptAside(state: BuilderState): Kept {
	const base = state.base;
	return {
		display: keepsOthers(state.kind, state.query, state.display),
		queries: Object.keys(base?.queries ?? {}).filter((name) => name !== "main"),
		fields: Object.keys(base ?? {}).filter((name) => !WIDGET_FIELDS.has(name)),
	};
}

export type Kept = { display: boolean; queries: readonly string[]; fields: readonly string[] };

/** A member id's field name, for a fresh entry id. */
export const lastPart = (member: string) => parseMemberId(member)?.name ?? member;

/** Every entry id in the query, so a new one never repeats one. */
function ids(query: StoredQuery | undefined): Set<string> {
	if (query === undefined) return new Set();
	return new Set([
		...query.measures.map((m) => m.id),
		...(query.dimensions ?? []).map((d) => d.id),
		...(query.calc ?? []).map((c) => c.id),
	]);
}

/** A readable id from a name ("hours", "hours2"), unique in the query. */
export function freshId(query: StoredQuery | undefined, name: string): EntryId {
	const base = name.replaceAll(/[^A-Za-z0-9]+/gu, "_").replaceAll(/^_|_$/gu, "") || "entry";
	const taken = ids(query);
	if (!taken.has(base)) return base;
	let n = 2;
	while (taken.has(`${base}${n}`)) n += 1;
	return `${base}${n}`;
}

/** Whether a formula reads an entry, on any row. */
export const refersTo = (node: StoredFormulaNode, id: string): boolean =>
	"ref" in node ? node.ref === id : "args" in node && node.args.some((a) => refersTo(a, id));

/** The kind that fits the query, until the person picks one. */
function fittingKind(query: StoredQuery | undefined): string {
	if (query === undefined) return "number";
	if (query.time?.grain !== undefined) return "line";
	if ((query.dimensions ?? []).length === 0) return "number";
	return (query.calc ?? []).length > 0 ? "table" : "bar";
}

/**
 * The state with its display fitted to its kind and query, after a change from `before`, and
 * the options that took away named (`dropped`), so the builder can say so.
 */
function fitDisplay(before: StoredQuery | undefined, given: BuilderState): BuilderState {
	const { dropped: _last, ...state } = given;
	if (state.display === undefined) return state;
	const display = pruned(state.display, { kind: state.kind, before, after: state.query });
	const gone = Object.keys(state.display).filter((name) => !Object.hasOwn(display, name));
	return ownFigures(state.display, {
		...state,
		display,
		...(gone.length === 0 ? {} : { dropped: gone }),
	});
}

/**
 * The state without a typed figure its option named `before` and no longer names: the option
 * now names another entry or none, or the kind no longer takes it. A figure lives only as what
 * its option shows, and a calc no option named (one a host wrote) is never taken for one.
 */
export function ownFigures(before: Display | undefined, state: BuilderState): BuilderState {
	const query = state.query;
	const calcs = query?.calc ?? [];
	const stray = calcs.filter((c) => {
		if (!isTypedFigure(c)) return false;
		return before?.[c.typedFor] === c.id && state.display?.[c.typedFor] !== c.id;
	});
	if (query === undefined || stray.length === 0) return state;
	return { ...state, query: { ...query, calc: calcs.filter((c) => !stray.includes(c)) } };
}

/**
 * Whether a widget asks for its whole beside its buckets (`time.whole`): a number over time,
 * whose headline is the whole range's and never a bucket's, small charts, each headed by its own
 * whole range's value for the same reason, and a table over time that draws
 * each row's buckets as a small chart (`display.trend`), whose rows are the whole's.
 */
function wantsWhole(state: BuilderState, time: NonNullable<StoredQuery["time"]>): boolean {
	if (time.grain === undefined) return false;
	if (state.kind === "number" || state.kind === "multiples") return true;
	return state.kind === "table" && (displayOf("table", state.display).trend ?? []).length > 0;
}

/** The state with its query's time asking for its whole exactly when its kind, grain and display want it. */
export function fitWhole(state: BuilderState): BuilderState {
	const query = state.query;
	const time = query?.time;
	if (query === undefined || time === undefined) return state;
	const wants = wantsWhole(state, time);
	if ((time.whole === true) === wants) return state;
	const { whole: _had, ...without } = time;
	return { ...state, query: { ...query, time: wants ? { ...without, whole: true } : without } };
}

/**
 * The state with its title and kind following the query where the person has not set them, and
 * its display kept to what that kind and query take. A change to the kind or the time asks for
 * the whole or drops it (`fitWhole`); any other change leaves the time as it was, so a widget
 * opened from code keeps what it had.
 */
function settle(meta: Meta, before: StoredQuery | undefined, state: BuilderState): BuilderState {
	const next = {
		...state,
		...(state.titleSet ? {} : { title: fittingTitle(meta, state.query) }),
		...(state.kindSet ? {} : { kind: fittingKind(state.query) }),
	};
	const touched = next.kind !== state.kind || before?.time !== state.query?.time;
	return fitDisplay(before, touched ? fitWhole(next) : next);
}

/**
 * The query without an order that names an entry it no longer has: a measure, a group or a calc
 * removed takes the order of the rows by it away too, as a group's ranking by it goes.
 */
function liveOrder(query: StoredQuery): StoredQuery {
	if (query.order === undefined) return query;
	const has = ids(query);
	const order = query.order.filter((o) => has.has(o.by));
	if (order.length === query.order.length) return query;
	const { order: _gone, ...rest } = query;
	return order.length === 0 ? rest : { ...rest, order };
}

export function withQuery(meta: Meta, state: BuilderState, query: StoredQuery): BuilderState {
	const { removed: _last, ...rest } = state;
	return settle(meta, state.query, { ...rest, query: liveOrder(query) });
}

/** Back to no measure: the next one picks the source again. */
export function cleared(meta: Meta, state: BuilderState): BuilderState {
	return settle(meta, state.query, { ...state, query: undefined });
}

/** The source's first time field over the builder's starting range (`startRange`). */
export function defaultTime(
	meta: Meta,
	name: string,
	range: DateRange = DEFAULT_RANGE,
): StoredQuery["time"] {
	const time = sourceIn(meta, name)?.dimensions.find((d) => d.type === "time");
	return time === undefined ? undefined : { dimension: time.id, range };
}

/**
 * A query started under a kind the person already picked: a kind that runs over time is given
 * its dates at once (`timedFor`), as when it is picked for a query already there.
 */
export function startQuery(meta: Meta, state: BuilderState, query: StoredQuery): BuilderState {
	return withQuery(meta, state, state.kindSet ? timedFor(state.kind, query) : query);
}

/**
 * Picks the kind, before a measure or after. A kind that runs over time gives a lone value its
 * dates (`timedFor`), so a line is a line as soon as it is picked.
 */
export function setKind(meta: Meta, state: BuilderState, kind: string): BuilderState {
	const query = state.query === undefined ? undefined : timedFor(kind, state.query);
	// A title that follows the widget says the dates it was just given ("Tasks per day").
	const title = state.titleSet ? state.title : fittingTitle(meta, query);
	const next = { ...state, kind, kindSet: true, query, title };
	return fitDisplay(state.query, kind === state.kind ? next : fitWhole(next));
}

export function setTitle(meta: Meta, state: BuilderState, title: string): BuilderState {
	if (title.trim() === "") return settle(meta, state.query, { ...state, title, titleSet: false });
	return { ...state, title, titleSet: true };
}

/**
 * The widget to save, or undefined until it has a measure. An edited widget keeps everything the
 * builder does not edit; only its kind, title, main query and display change. An empty display
 * is not written.
 */
export function widgetOf(state: BuilderState): Widget | undefined {
	if (state.query === undefined) return undefined;
	const { display: _was, description: _said, ...kept } = state.base ?? {};
	const display = state.display ?? {};
	return {
		...kept,
		kind: state.kind,
		title: state.title || "Untitled widget",
		...(state.description === undefined ? {} : { description: state.description }),
		queries: { ...state.base?.queries, main: state.query },
		...(Object.keys(display).length === 0 ? {} : { display }),
	};
}
