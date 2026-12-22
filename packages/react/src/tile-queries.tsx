import {
	type Doc,
	isReservedKey,
	MAX_TILES_PER_REQUEST,
	type Tab,
	type TileAnswer,
	type Widget,
} from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import type { TileRenderer, TileRendererProps } from "./renderers/props";

// The declaration belongs to installed code. The answers travel with main through the
// existing frame, cache and stale handling, never in a document or the wire format.
const names = Symbol("queries");
const extra = Symbol("answers");
type Declared = TileRenderer & { readonly [names]?: readonly string[] };
type Answers = Readonly<Record<string, TileAnswer>>;
type Group = TileAnswer & { readonly [extra]?: Answers };

export function queryNames(renderer: Declared | undefined) {
	return renderer?.[names];
}

export function missingQuery(renderer: TileRenderer | undefined, widget?: Widget) {
	return queryNames(renderer)?.find(
		(name) => widget === undefined || !Object.hasOwn(widget.queries, name),
	);
}

// The editor changes main only. Offer kinds that can reuse the other stored queries.
export function availableKinds(renderers: Readonly<Record<string, TileRenderer>>, widget?: Widget) {
	return Object.keys(renderers).filter(
		(kind) => missingQuery(renderers[kind], widget) === undefined,
	);
}

export function withAnswers(main: TileAnswer, answers: Answers): Group {
	return { ...main, [extra]: answers };
}

export function answersOf(main: Group) {
	return main[extra];
}

export type Companions = ReadonlyMap<string, readonly string[]>;

export function companionsFor(
	doc: Doc | undefined,
	tab: Tab | undefined,
	renderers: Readonly<Record<string, TileRenderer>>,
): Companions {
	const requested = new Map<string, readonly string[]>();
	if (doc === undefined || tab === undefined) return requested;
	for (const { widget } of tab.layout) {
		const kind = doc.widgets[widget]?.kind;
		if (kind === undefined || !Object.hasOwn(renderers, kind)) continue;
		const queries = queryNames(renderers[kind]);
		if (queries !== undefined) requested.set(widget, queries);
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
 */
export function withQueries<const Name extends string>(
	required: readonly Name[],
	Draw: (props: TileRendererProps & { answers: Readonly<Record<Name, TileAnswer>> }) => ReactNode,
): TileRenderer {
	validate(required);
	const queries = [...required];
	function Together(props: TileRendererProps) {
		const answers = answersOf(props.answer);
		// The renderer can change while a previous answer is still on screen.
		if (answers === undefined || queries.some((name) => !Object.hasOwn(answers, name)))
			return <div className="dd-tile-state">{props.messages.tileFailed}</div>;
		return <Draw {...props} answers={answers} />;
	}
	return Object.assign(Together, { [names]: queries });
}
