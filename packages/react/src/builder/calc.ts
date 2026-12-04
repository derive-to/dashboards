import {
	changeOf,
	type EntryId,
	entryAliases,
	type Format,
	type StoredFormulaNode,
	type StoredQuery,
	shareOf,
} from "@derive-to/dashboards-core";
import { type BuilderState, freshId, ownFigures, refersTo, withQuery } from "./base";
import { figureId, isFigureOf, isTypedFigure, setOption, typedFigures } from "./display";
import { labelOf, type Meta } from "./labels";

/** Calculations the builder offers by name; each writes an ordinary formula. */
export type CalcPreset = "share" | "bucketShare" | "change" | "difference";

type Preset = { label: (measure: string) => string; format: Format; previous: boolean };

const PRESETS: Record<CalcPreset, Preset> = {
	share: { label: (m) => `Share of ${m}`, format: "percent", previous: false },
	bucketShare: { label: (m) => `Share of ${m} in its period`, format: "percent", previous: false },
	change: { label: (m) => `Change in ${m}`, format: "percent", previous: true },
	difference: { label: (m) => `Difference in ${m}`, format: "number", previous: true },
};
const ALL: readonly CalcPreset[] = ["share", "bucketShare", "change", "difference"];

/**
 * The presets that fit the query: a share of each period needs a grain; a change reads the
 * whole range, so it needs a time field and no grain. What does not fit is not offered.
 */
export function presetsFor(query: StoredQuery | undefined): CalcPreset[] {
	const first = query?.measures[0];
	if (query === undefined || first === undefined) return [];
	const grain = query.time?.grain !== undefined;
	const time = query.time !== undefined;
	const added = new Set((query.calc ?? []).map((c) => JSON.stringify(c.formula)));
	return ALL.filter((p) => {
		if (added.has(JSON.stringify(presetFormula(p, first.id)))) return false;
		if (p === "bucketShare") return grain;
		return PRESETS[p].previous ? time && !grain : true;
	});
}

function presetFormula(preset: CalcPreset, ref: EntryId): StoredFormulaNode {
	if (preset === "share") return shareOf(ref);
	if (preset === "bucketShare") return shareOf(ref, "bucket");
	if (preset === "change") return changeOf(ref);
	return { op: "-", args: [{ ref }, { ref, of: "previous" }] };
}

/** The query's time with a comparison, when a calc reads the previous period and none is set. */
function withComparison(query: StoredQuery, preset: CalcPreset): Pick<StoredQuery, "time"> {
	const time = query.time;
	if (!PRESETS[preset].previous || time === undefined || time.compare !== undefined) return {};
	return { time: { ...time, compare: "previous_period" } };
}

/** Adds a preset calculation of the first measure; a change brings its comparison along. */
export function addCalc(meta: Meta, state: BuilderState, preset: CalcPreset): BuilderState {
	const query = state.query;
	const first = query?.measures[0];
	if (query === undefined || first === undefined || !presetsFor(query).includes(preset))
		return state;
	const { label, format } = PRESETS[preset];
	const calc = {
		id: freshId(query, preset),
		formula: presetFormula(preset, first.id),
		label: label((first.label ?? labelOf(meta, first.measure)).toLowerCase()),
		format,
	};
	return withQuery(meta, state, {
		...query,
		...withComparison(query, preset),
		calc: [...(query.calc ?? []), calc],
	});
}

export function updateCalc(
	meta: Meta,
	state: BuilderState,
	id: EntryId,
	change: { label?: string; format?: Format },
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const calc = (query.calc ?? []).map((c) => (c.id === id ? { ...c, ...change } : c));
	return withQuery(meta, state, { ...query, calc });
}

/** Removes a calc and any calc that read it. */
export function removeCalc(meta: Meta, state: BuilderState, id: EntryId): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const calc = (query.calc ?? []).filter((c) => c.id !== id && !refersTo(c.formula, id));
	return withQuery(meta, state, { ...query, calc });
}

/** Adds a calculation of the widget's own, from a formula the builder has already read. */
export function addFormula(
	meta: Meta,
	state: BuilderState,
	calc: { label: string; formula: StoredFormulaNode },
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	const id = freshId(query, calc.label);
	const next = { id, formula: calc.formula, label: calc.label };
	return withQuery(meta, state, { ...query, calc: [...(query.calc ?? []), next] });
}

/** The figure typed for a display option, when it has one (`figureId`). */
export const figureOf = (state: BuilderState, option: string): number | undefined => {
	const id = state.display?.[option];
	if (!isFigureOf(option, id)) return undefined;
	const calc = state.query?.calc?.find((c) => c.id === id);
	const formula = calc !== undefined && isTypedFigure(calc) ? calc.formula : undefined;
	return formula !== undefined && "lit" in formula && typeof formula.lit === "number"
		? formula.lit
		: undefined;
};

/**
 * A typed figure as the entry a display option names (a number's target): a calc of that one
 * number under the option's own id (`figureId`), named `label`, made or changed in place. A calc
 * a person made is never touched: one the option named before only stops being named. With no
 * figure the option is cleared, and the figure's calc goes with it (`ownFigures`).
 */
export function setFigure(
	meta: Meta,
	state: BuilderState,
	change: {
		option: string;
		figure: number | undefined;
		label: string;
		/** The entry the figure is read beside, whose unit and scale it is read in (`readsAs`). */
		readsAs?: EntryId | undefined;
	},
): BuilderState {
	const query = state.query;
	if (query === undefined) return state;
	if (change.figure === undefined || !Number.isFinite(change.figure)) {
		// Only a figure is cleared here: an entry picked in the menu is the menu's to change.
		if (figureNamed(state, change.option) === undefined) return state;
		return ownFigures(state.display, {
			...state,
			display: setOption(state.display ?? {}, change.option, undefined),
		});
	}
	const id = figureIdFor(state, query, change.option);
	const calc = {
		id,
		formula: { lit: change.figure },
		label: change.label,
		readsAs: readBeside(query, change.readsAs, id),
	};
	const others = (query.calc ?? []).filter((c) => c.id !== id);
	const held = { ...query, calc: [...others, calc] };
	// The query holds the figure before the option names it: an option is kept across a change
	// only where it names an entry the query already had.
	const next = {
		...state,
		query: held,
		display: setOption(state.display ?? {}, change.option, id),
	};
	return withQuery(meta, next, held);
}

/** What a typed figure is read beside: always an entry, so it is known as the builder's own. */
const readBeside = (query: StoredQuery, given: EntryId | undefined, id: EntryId): EntryId =>
	given ?? query.measures[0]?.id ?? id;

/** The figure the builder typed that an option names, if it names one. */
function figureNamed(state: BuilderState, option: string): EntryId | undefined {
	const named = state.display?.[option];
	return isFigureOf(option, named) && typedFigures(state.query).has(named) ? named : undefined;
}

/**
 * The id of an option's typed figure: the one it names, or else the first figure id no calc of
 * the query holds (a host may hold the first).
 */
function figureIdFor(state: BuilderState, query: StoredQuery, option: string): EntryId {
	const named = figureNamed(state, option);
	if (named !== undefined) return named;
	const taken = new Set(entryAliases(query).keys());
	let n = 1;
	while (taken.has(figureId(option, n))) n++;
	return figureId(option, n);
}
