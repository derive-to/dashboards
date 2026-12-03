// Agents name things the way people do: "Signups", "Plan", "Tasks". A question may name a
// source, measure or field by its id, its short name or its label; each is turned into its id
// here, and a name that matches nothing is refused with the names that would have worked.
//
// The names known here are the viewer's own catalogue (`/meta`), which leaves out what they may
// not read. So a name it lacks that could be a member's id or short name is not judged here: it
// is sent on as the id it would be, and the server says which it is, FORBIDDEN (naming it) for
// a member this viewer may not read, or that there is none. Only then is the question refused
// with the names that would have worked (`missing`).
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

/** A name as a member's own name is written: a letter, then letters, digits or underscores. */
const OWN_NAME = /^[A-Za-z][A-Za-z0-9_]*$/u;

/**
 * The id a name the catalogue lacks would have as the source's own member: itself when it is
 * already one (`task.amount`), or the source's name before a short one (`amount`). None for
 * anything else (a label, another source's id), which names no member of this source.
 */
function candidateId(source: Source, name: string): string | undefined {
	const ref = parseMemberId(name);
	if (ref !== undefined)
		return ref.source === source.name && ref.join === undefined ? name : undefined;
	return OWN_NAME.test(name) ? `${source.name}.${name}` : undefined;
}

/**
 * A name a question used that the viewer's catalogue lacks, sent on as the id it would be
 * (`id`), with the refusal to give if the server finds no such member either.
 */
export type Missing = { id: string; refusal: HttpError };

/** One of the source's own members by any of its names, or the id a name the catalogue lacks would be. */
function ownId(
	at: Resolving,
	what: { kind: "field" | "measure"; entries: readonly Named[] },
	name: string,
): string {
	const found = pick(what.entries, name);
	if (found !== undefined) return found.id;
	const refusal = unknown(what.kind, name, what.entries);
	const id = candidateId(at.source, name);
	if (id === undefined) throw refusal;
	at.missing.push({ id, refusal });
	return id;
}

type Resolving = { source: Source; missing: Missing[] };

/** A field's id: one of the source's own, by any of its names, or a joined one already by id. */
function memberId(at: Resolving, name: string): string {
	if (parseMemberId(name)?.join !== undefined) return name;
	return ownId(at, { kind: "field", entries: at.source.dimensions }, name);
}

const measureId = (at: Resolving, name: string): string =>
	ownId(at, { kind: "measure", entries: at.source.measures }, name);

/** Every `member` in a filter tree, by id; the tree is otherwise as given. */
function filterIds(at: Resolving, filter: unknown): unknown {
	if (Array.isArray(filter)) return filter.map((f) => filterIds(at, f));
	if (typeof filter !== "object" || filter === null) return filter;
	return Object.fromEntries(
		Object.entries(filter).map(([key, value]) =>
			key === "member" && typeof value === "string"
				? [key, memberId(at, value)]
				: [key, filterIds(at, value)],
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

/**
 * The question with every source, measure and field named by its id. `missing` holds each name
 * that was not in the viewer's catalogue and was sent on as the id it would be, with the
 * refusal to give if the server says there is no such member (it says FORBIDDEN itself for one
 * the viewer may not read).
 */
export function resolveQuery<Q extends Loose>(
	meta: MetaResponse,
	query: Q,
): { query: Q; missing: readonly Missing[] } {
	const at: Resolving = { source: sourceOf(meta, query.source), missing: [] };
	const resolved = {
		...query,
		source: at.source.name,
		measures: query.measures.map((m) => ({ ...m, measure: measureId(at, m.measure) })),
		...(query.dimensions === undefined
			? {}
			: { dimensions: query.dimensions.map((d) => ({ ...d, member: memberId(at, d.member) })) }),
		...(query.time === undefined
			? {}
			: { time: { ...query.time, dimension: memberId(at, query.time.dimension) } }),
		...(query.filters === undefined ? {} : { filters: filterIds(at, query.filters) }),
	};
	return { query: resolved, missing: at.missing };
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
