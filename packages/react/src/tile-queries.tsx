import {
	type Doc,
	isReservedKey,
	MAX_TILES_PER_REQUEST,
	type Tab,
	type TileAnswer,
	type TileResult,
	type Widget,
} from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import { viewOf } from "./kinds/made";
import type { TileRenderer, TileRendererProps } from "./renderers/props";

// The declaration belongs to installed code. The answers travel with the tile's own through the
// existing frame, cache and stale handling, never in a document or the wire format.
const names = Symbol("queries");
const extra = Symbol("answers");
const first = Symbol("lead");
const more = Symbol("waiting");
type Declared = TileRenderer & { readonly [names]?: readonly string[] };
type Answers = Readonly<Record<string, TileResult>>;
type Failure = Extract<TileResult, { error: unknown }>["error"];
type Group = TileAnswer & {
	readonly [extra]?: Answers;
	readonly [first]?: string;
	readonly [more]?: boolean | Failure;
};

/**
 * The queries a tile reads beside or in place of "main": the one its drill, notes and file are of
 * (`lead`), the others read with it, and which of those it can be drawn without.
 */
export type Asked = {
	lead: string;
	others: readonly string[];
	optional?: ReadonlySet<string>;
};

export function queryNames(renderer: Declared | undefined) {
	return renderer?.[names];
}

/** The queries a kind's view reads for a widget: the ones it has of those the kind asks, needed ones first. */
function viewAsks(renderer: TileRenderer | undefined, widget: Widget): Asked | undefined {
	const kind = viewOf(renderer)?.kind;
	if (kind === undefined) return undefined;
	const needed = Object.keys(kind.queries).filter((name) => kind.queries[name] === "required");
	const optional = Object.keys(kind.queries).filter((name) => kind.queries[name] === "optional");
	const [lead, ...others] = [...needed, ...optional].filter((name) =>
		Object.hasOwn(widget.queries, name),
	);
	if (lead === undefined) return undefined;
	return { lead, others, optional: new Set(optional) };
}

/** What a tile asks for beyond one query named "main"; undefined when that is all. */
export function askedOf(renderer: TileRenderer | undefined, widget: Widget): Asked | undefined {
	const declared = queryNames(renderer);
	if (declared !== undefined) return { lead: "main", others: declared };
	const asked = viewAsks(renderer, widget);
	return asked?.lead === "main" && asked.others.length === 0 ? undefined : asked;
}

/** Whether a widget's tile asks the server for nothing: it draws itself, or has no query its kind reads. */
export function asksNothing(renderer: TileRenderer | undefined, widget: Widget): boolean {
	if (renderer?.drawsItself === true) return true;
	return viewOf(renderer) !== undefined && viewAsks(renderer, widget) === undefined;
}

/** The first query a widget's kind cannot be drawn without and the widget does not have. */
export function missingQuery(renderer: TileRenderer | undefined, widget?: Widget) {
	const kind = viewOf(renderer)?.kind;
	const needed =
		kind === undefined
			? queryNames(renderer)
			: Object.keys(kind.queries).filter((name) => kind.queries[name] === "required");
	return needed?.find((name) => widget === undefined || !Object.hasOwn(widget.queries, name));
}

/** Whether the builder offers a kind as a way to draw the query it holds as "main". */
function drawsMain(renderer: TileRenderer | undefined, widget: Widget | undefined): boolean {
	const kind = viewOf(renderer)?.kind;
	if (kind === undefined)
		return renderer?.drawsItself !== true && missingQuery(renderer, widget) === undefined;
	return (
		Object.keys(kind.queries).every(
			(name) =>
				name === "main" ||
				kind.queries[name] === "optional" ||
				(widget !== undefined && Object.hasOwn(widget.queries, name)),
		) && Object.hasOwn(kind.queries, "main")
	);
}

/**
 * The kinds the builder draws a query as: those that read "main", with what else they need already
 * on the widget. The widget's own kind is one of them, whatever it asks.
 */
export function availableKinds(renderers: Readonly<Record<string, TileRenderer>>, widget?: Widget) {
	return Object.keys(renderers).filter(
		(kind) => kind === widget?.kind || drawsMain(renderers[kind], widget),
	);
}

/** A tile's own answer with the others read with it; `waiting` while one it can be drawn without is out. */
export function withAnswers(
	main: TileAnswer,
	answers: Answers,
	{ lead = "main", waiting = false }: { lead?: string | undefined; waiting?: boolean } = {},
): Group {
	return { ...main, [extra]: answers, [first]: lead, [more]: waiting };
}

/** Whether a query the tile can be drawn without has still to answer. */
export const isWaiting = (answer: Group) => answer[more] !== undefined && answer[more] !== false;

/** An answer whose stream ended before every query came: what is still out failed, until it is asked again. */
export const cutShort = (answer: Group, error: Failure): Group => ({ ...answer, [more]: error });

/** What became of a query that has not come. */
export function outOf(answer: Group) {
	const why = answer[more];
	return typeof why === "object"
		? ({ state: "failed", error: why } as const)
		: ({ state: "loading" } as const);
}

export function answersOf(main: Group) {
	return main[extra];
}

/** The query a tile's own answer is to. */
export const leadOf = (answer: Group) => answer[first] ?? "main";

/** The answers read with a tile's own that did answer, by name. */
export function answeredWith(main: Group): Readonly<Record<string, TileAnswer>> {
	return Object.fromEntries(
		Object.entries(main[extra] ?? {}).filter(
			(entry): entry is [string, TileAnswer] => !("error" in entry[1]),
		),
	);
}

export type Companions = ReadonlyMap<string, Asked>;

export function companionsFor(
	doc: Doc | undefined,
	tab: Tab | undefined,
	renderers: Readonly<Record<string, TileRenderer>>,
): Companions {
	const requested = new Map<string, Asked>();
	if (doc === undefined || tab === undefined) return requested;
	for (const { widget: id } of tab.layout) {
		const widget = doc.widgets[id];
		if (widget === undefined || !Object.hasOwn(renderers, widget.kind)) continue;
		const asked = askedOf(renderers[widget.kind], widget);
		if (asked !== undefined) requested.set(id, asked);
	}
	return requested;
}

function validate(required: readonly string[]) {
	if (required.length === 0 || required.length >= MAX_TILES_PER_REQUEST)
		throw new RangeError(`Declare between 1 and ${MAX_TILES_PER_REQUEST - 1} extra queries.`);
	if (new Set(required).size !== required.length || required.includes("main"))
		throw new TypeError("Give each extra query once. The tile already requests main.");
	if (required.some((name) => name.trim() === "" || name.length > 100 || isReservedKey(name)))
		throw new TypeError("Use a stored query name of 1 to 100 characters.");
}

/**
 * Draw a saved widget from main (`answer`) and the required named queries (`answers`).
 * All are read together under the dashboard's picks. A refusal blocks the whole tile.
 * Drill, CSV and the editor's query preview still describe main alone.
 *
 * @deprecated Define the kind with its `queries` (`defineKind`) and draw it with `kindView`.
 */
export function withQueries<const Name extends string>(
	required: readonly Name[],
	Draw: (props: TileRendererProps & { answers: Readonly<Record<Name, TileAnswer>> }) => ReactNode,
): TileRenderer {
	validate(required);
	const queries = [...required];
	function Together(props: TileRendererProps) {
		const answers = answeredWith(props.answer);
		// The renderer can change while a previous answer is still on screen.
		if (queries.some((name) => !Object.hasOwn(answers, name)))
			return <div className="dd-tile-state">{props.messages.tileFailed}</div>;
		return <Draw {...props} answers={answers} />;
	}
	return Object.assign(Together, { [names]: queries });
}
