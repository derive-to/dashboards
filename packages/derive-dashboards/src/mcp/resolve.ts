// Agents name things the way people do: "Signups", "Plan", "Tasks". A question may name a
// source, measure or field by its id, its short name or its label; each is turned into its id
// here, and a name that matches nothing is refused with the names that would have worked.
import { type MetaResponse, parseMemberId } from "@derive-to/dashboards-core";
import { HttpError } from "../http";

type Source = MetaResponse["sources"][number];
type Named = { id: string; label: string };

const fold = (text: string) => text.trim().toLowerCase();

/** A member id without its source: `name`, or `join.name`. */
function afterSource(id: string): string | undefined {
	const ref = parseMemberId(id);
	if (ref === undefined) return undefined;
	return ref.join === undefined ? ref.name : `${ref.join}.${ref.name}`;
}

/** The one entry `name` names, by id, by the part after the source, or by label. */
function pick<T extends Named>(entries: readonly T[], name: string): T | undefined {
	const wanted = fold(name);
	return (
		entries.find((e) => e.id === name) ??
		entries.find((e) => fold(afterSource(e.id) ?? "") === wanted) ??
		entries.find((e) => fold(e.label) === wanted)
	);
}

const unknown = (what: string, name: string, choices: readonly Named[]) =>
	new HttpError(
		400,
		"QUERY_INVALID",
		`There is no ${what} "${name}". Use one of: ${choices
			.slice(0, 40)
			.map((c) => `${c.label} (${c.id})`)
			.join(", ")}.`,
	);

/** The source a question reads, by name or label. */
export function sourceOf(meta: MetaResponse, name: string): Source {
	const found = pick(
		meta.sources.map((s) => ({ ...s, id: s.name })),
		name,
	);
	if (found === undefined)
		throw unknown(
			"source",
			name,
			meta.sources.map((s) => ({ id: s.name, label: s.label })),
		);
	return found;
}

/** A field's id: one of the source's own, by any of its names, or a joined one already by id. */
function memberId(source: Source, name: string): string {
	if (parseMemberId(name)?.join !== undefined) return name;
	const found = pick(source.dimensions, name);
	if (found === undefined) throw unknown("field", name, source.dimensions);
	return found.id;
}

function measureId(source: Source, name: string): string {
	const found = pick(source.measures, name);
	if (found === undefined) throw unknown("measure", name, source.measures);
	return found.id;
}

/** Every `member` in a filter tree, by id; the tree is otherwise as given. */
function filterIds(source: Source, filter: unknown): unknown {
	if (Array.isArray(filter)) return filter.map((f) => filterIds(source, f));
	if (typeof filter !== "object" || filter === null) return filter;
	return Object.fromEntries(
		Object.entries(filter).map(([key, value]) =>
			key === "member" && typeof value === "string"
				? [key, memberId(source, value)]
				: [key, filterIds(source, value)],
		),
	);
}

type Loose = {
	source: string;
	measures: readonly { measure: string }[];
	dimensions?: readonly { member: string }[];
	time?: { dimension: string };
	filters?: unknown;
};

/** The question with every source, measure and field named by its id. */
export function resolveQuery<Q extends Loose>(meta: MetaResponse, query: Q): Q {
	const source = sourceOf(meta, query.source);
	return {
		...query,
		source: source.name,
		measures: query.measures.map((m) => ({ ...m, measure: measureId(source, m.measure) })),
		...(query.dimensions === undefined
			? {}
			: {
					dimensions: query.dimensions.map((d) => ({ ...d, member: memberId(source, d.member) })),
				}),
		...(query.time === undefined
			? {}
			: { time: { ...query.time, dimension: memberId(source, query.time.dimension) } }),
		...(query.filters === undefined ? {} : { filters: filterIds(source, query.filters) }),
	};
}

/** A dashboard named by id or title, from those the viewer can open. */
export function dashboardOf(
	listed: readonly { id: string; title: string }[],
	name: string,
): { id: string; title: string } {
	const found =
		listed.find((d) => d.id === name) ?? listed.find((d) => fold(d.title) === fold(name));
	if (found !== undefined) return found;
	throw new HttpError(
		404,
		"NOT_FOUND",
		`There is no dashboard "${name}". Open one of: ${listed.map((d) => `${d.title} (${d.id})`).join(", ")}.`,
	);
}
