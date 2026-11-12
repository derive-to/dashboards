import {
	changeOf,
	type EntryId,
	type Format,
	type StoredFormulaNode,
	type StoredQuery,
	shareOf,
} from "@derive-dashboards/core";
import { type BuilderState, freshId, refersTo, withQuery } from "./base";
import type { Meta } from "./labels";

/** Calculations the builder offers by name; each writes an ordinary formula. */
export type CalcPreset = "share" | "bucketShare" | "change" | "difference";

const PRESETS: Record<CalcPreset, { label: string; format: Format; previous: boolean }> = {
	share: { label: "Share", format: "percent", previous: false },
	bucketShare: { label: "Share of period", format: "percent", previous: false },
	change: { label: "Change", format: "percent", previous: true },
	difference: { label: "Difference", format: "number", previous: true },
};
const ALL: readonly CalcPreset[] = ["share", "bucketShare", "change", "difference"];

/**
 * The presets that fit the query: a share of each period needs a grain; a change reads the
 * whole range, so it needs a time field and no grain. What does not fit is not offered.
 */
export function presetsFor(query: StoredQuery | undefined): CalcPreset[] {
	if (query === undefined) return [];
	const grain = query.time?.grain !== undefined;
	const time = query.time !== undefined;
	return ALL.filter((p) => {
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
		label,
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
