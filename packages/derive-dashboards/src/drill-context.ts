import {
	type DimensionDef,
	type Drill,
	type DrillClock,
	type DrillField,
	drillMeasure,
	offeredMembers,
	type Readable,
	resolveMeasure,
	resultColumns,
	stepMembers,
	type WireQuery,
} from "@derive-to/dashboards-core";
import type { Execution } from "./execute";
import { HttpError } from "./http";

/** Which fields this viewer may see in a drill: a sensitive one only when `access.sensitive` says so. */
export function readableFor(x: Execution): Readable {
	const { options } = x.rt;
	const viewer = x.principal.channel === "user" ? x.principal.viewer : undefined;
	return (member: string, def: DimensionDef) =>
		def.sensitive !== true ||
		(viewer !== undefined && options.access.sensitive?.(viewer, member) === true);
}

/** The clock the engine resolves ranges by, so a drill's window matches the tile's. */
export const clockOf = (x: Execution): DrillClock => ({
	now: x.now,
	calendar: x.calendar,
	quantumSeconds: x.rt.options.cache?.quantum ?? 60,
});

/** The same execution, running another query. */
export const running = (x: Execution, query: WireQuery): Execution => ({ ...x, query });

/** Whether the viewer may read a field on its own: the free-query rule, `view` on the member. */
function mayRead(x: Execution, member: string): Promise<boolean> {
	if (x.principal.channel !== "user") return Promise.resolve(false);
	return Promise.resolve(
		x.rt.options.access.can(x.principal.viewer, "view", { kind: "member", id: member }),
	);
}

/**
 * A drill's steps on fields the tile does not already group by: each needs `view` on its member,
 * as a free query's fields do, since it reads a field the tile never showed.
 */
export async function checkSteps(x: Execution, drill: Drill): Promise<void> {
	const grouped = new Set([
		...(x.query.dimensions ?? []).map((d) => d.member),
		...(x.query.time === undefined ? [] : [x.query.time.dimension]),
	]);
	const extra = [...new Set(drill.steps.flatMap((s) => stepMembers(s)))].filter(
		(m) => !grouped.has(m),
	);
	const answers = await Promise.all(extra.map((m) => mayRead(x, m)));
	const refused = extra.find((_m, i) => answers[i] !== true);
	if (refused !== undefined)
		throw new HttpError(403, "FORBIDDEN", `You cannot read the member "${refused}".`);
}

/** The fields a drill can be broken down by that this viewer may read, each labelled as a column of it would be. */
export async function offeredFields(x: Execution, drill: Drill): Promise<DrillField[]> {
	const { model } = x.rt.options;
	const taken = drill.steps.flatMap((s) => stepMembers(s));
	const ids = offeredMembers(model, x.query, taken, readableFor(x));
	const allowed = await Promise.all(ids.map((id) => mayRead(x, id)));
	const kept = ids.filter((_id, i) => allowed[i] === true);
	// Labelled together, so two fields through one join read apart ("Assignee name", "Assignee team").
	const dimensions = kept.map((member, i) => ({ id: `d${i + 1}` as const, member }));
	const columns = resultColumns(model, { ...x.query, dimensions });
	return kept.map((id, i) => ({ id, label: columns[i]?.label ?? id }));
}

/** Whether a drill's line adds up across groups, so its share of the step before means something. */
export function additive(x: Execution, set: WireQuery, drill: Drill): boolean {
	const line = drillMeasure(set, drill);
	const measure =
		line?.startsWith("m") === true ? set.measures[Number(line.slice(1)) - 1] : undefined;
	const def =
		measure === undefined
			? undefined
			: resolveMeasure(x.rt.options.model, set.source, measure.measure);
	return def?.merge === "sum";
}
