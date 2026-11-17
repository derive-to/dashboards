import type { Model, SourceDef } from "@derive-to/dashboards-core";

/** How many distinct values a dimension has, by its member id (`task.status`); missing when unknown. */
export type Cardinality = ReadonlyMap<string, number>;

/** A breakdown is worth a bar when it has at least two values and few enough to read. */
export const FEW = { min: 2, max: 30 };
export const MAX_DASHBOARDS = 3;

/** A source of the model by name; the names come from the model, so a missing one is a bug. */
export function sourceOf(model: Model, name: string): SourceDef {
	const def = model.sources[name];
	if (def === undefined) throw new Error(`The model has no source "${name}".`);
	return def;
}

export const shown = (d: { hidden?: boolean; sensitive?: boolean }) =>
	d.hidden !== true && d.sensitive !== true;

/** How many other sources join to each one: a table many point at is a lookup, not a fact. */
function inDegree(model: Model): Map<string, number> {
	const counts = new Map<string, number>();
	for (const def of Object.values(model.sources))
		for (const join of Object.values(def.joins ?? {}))
			counts.set(join.to, (counts.get(join.to) ?? 0) + 1);
	return counts;
}

/** A plain count of the source's rows: the measure every starter tile counts with. */
export const countOf = (def: SourceDef) =>
	Object.entries(def.measures).find(
		([, m]) => m.kind === "count" && m.where === undefined && m.distinct === undefined,
	)?.[0];

/** The sources a starter is made for, best first: facts with a time and measures of their own. */
export function rankSources(model: Model): string[] {
	const pointed = inDegree(model);
	const score = (name: string, def: SourceDef) =>
		(def.time === undefined ? 0 : 4) +
		Object.values(def.measures).filter((m) => m.kind !== "count" && shown(m)).length +
		Object.keys(def.joins ?? {}).length -
		2 * (pointed.get(name) ?? 0);
	return Object.entries(model.sources)
		.filter(([, def]) => countOf(def) !== undefined)
		.toSorted(
			([a, x], [b, y]) =>
				score(b, y) - score(a, x) ||
				Object.keys(y.dimensions).length - Object.keys(x.dimensions).length ||
				a.localeCompare(b),
		)
		.map(([name]) => name);
}

/** The dimensions a bar breaks down by: booleans, and text with a readable number of values. */
export function categories(name: string, def: SourceDef, cardinality: Cardinality): string[] {
	return Object.entries(def.dimensions)
		.filter(([dim, d]) => {
			if (!shown(d) || dim === def.time) return false;
			if (d.kind === "boolean") return true;
			const n = cardinality.get(`${name}.${dim}`) ?? 0;
			return d.kind === "string" && n >= FEW.min && n <= FEW.max;
		})
		.map(([dim]) => dim);
}

/** The text field a source is named by: its records title, else `name`, `title` or `label`. */
function titleOf(def: SourceDef): string | undefined {
	const title = def.records?.title;
	const dim =
		(typeof title === "string" ? title : undefined) ??
		["name", "title", "label"].find((d) => def.dimensions[d]?.kind === "string");
	const found = dim === undefined ? undefined : def.dimensions[dim];
	return found !== undefined && shown(found) ? dim : undefined;
}

/** A joined source's title to rank rows by ("Tasks by project"): the first one-row join that has one. */
export function rankedJoin(
	model: Model,
	def: SourceDef,
): { join: string; dim: string } | undefined {
	for (const [join, j] of Object.entries(def.joins ?? {})) {
		const to = model.sources[j.to];
		const dim = to === undefined || j.relationship === "one_to_many" ? undefined : titleOf(to);
		if (dim !== undefined) return { join, dim };
	}
	return undefined;
}
