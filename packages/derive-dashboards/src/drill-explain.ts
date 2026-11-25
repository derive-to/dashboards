import {
	type Cell,
	type DrillExplanationView,
	type DrillOperand,
	type DrillState,
	resultColumns,
	type Selection,
} from "@derive-to/dashboards-core";
import { formulaParts, type Scope, scopeSteps } from "@derive-to/dashboards-core/internal";
import { pathDigest } from "./drill-identity";
import type { Opened } from "./drill-open";
import { sealSelection } from "./drill-seal";
import type { Summed } from "./drill-summary";

/** A path of one sealed selection for a scope's steps, bound to this execution at the root. */
async function scopePath(o: Opened, selection: Selection): Promise<string[]> {
	if (selection.steps.length === 0 && selection.previous !== true) return [];
	const parent = await pathDigest([]);
	return [await sealSelection(o.scope, { ...selection, exec: o.pinned.id, parent })];
}

/**
 * The drill that opens one part of a formula on its own, in its own scope: the same path for a
 * part of the row, the whole tile for a total, the drill's time point for a bucket, the drill's
 * steps in the period before for a previous value.
 */
async function operandState(o: Opened, entry: string, scope: Scope): Promise<DrillState> {
	const base = {
		origin: o.scope.origin,
		entry,
		execution: o.execution,
		view: { by: "breakdown" as const },
	};
	if (scope === "row") return { ...base, path: o.path };
	const steps = scopeSteps(o.drill.steps, scope);
	const previous = scope === "previous" ? { previous: true as const } : {};
	return { ...base, path: await scopePath(o, { steps, ...previous }) };
}

/**
 * A formula's parts (Rules, section 2): each line it reads in the scope it reads it, with its
 * own value from the summary's reads (none read again), and the drill that opens it on its own.
 */
export async function explanationView(
	o: Opened,
	summed: Summed,
	entry: string,
): Promise<DrillExplanationView> {
	const parts = formulaParts(o.x.query, entry);
	const columns = resultColumns(o.x.rt.options.model, o.x.query);
	const operands = await Promise.all(
		parts.map(async (p): Promise<DrillOperand> => {
			const value: Cell = summed.scoped[p.scope]?.get(p.entry) ?? null;
			const column = columns.find((c) => c.id === p.entry);
			return {
				entry: p.entry,
				scope: p.scope,
				label: column?.label ?? p.entry,
				value,
				// Its own column, so a page writes a rate as a percent and an amount in its currency.
				...(column === undefined ? {} : { column }),
				state: await operandState(o, p.entry, p.scope),
				can: { ok: true },
			};
		}),
	);
	return { by: "explanation", operands };
}
