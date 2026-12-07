import {
	type MetaResponse,
	parseMemberId,
	type RefOf,
	type StoredFormulaNode,
	type StoredQuery,
} from "@derive-to/dashboards-core";
import { englishTitle, type TitleParts } from "./words";

export type Meta = MetaResponse;
type Source = Meta["sources"][number];

/** The source a member belongs to in the viewer's meta, by name. */
export function sourceIn(meta: Meta, name: string): Source | undefined {
	return meta.sources.find((s) => s.name === name);
}

function memberIn(source: Source | undefined, id: string) {
	return [...(source?.measures ?? []), ...(source?.dimensions ?? [])].find((m) => m.id === id);
}

/** A member by the id its own source lists it under: `person.name` for `task.owner.name`. */
function listedId(meta: Meta, member: string): string {
	const [source, join, name] = member.split(".");
	if (source === undefined || join === undefined || name === undefined) return member;
	const target = sourceIn(meta, source)?.joins.find((j) => j.name === join);
	return target === undefined ? member : `${target.source}.${name}`;
}

/** A field in the viewer's meta, its own (`task.status`) or one join away (`task.owner.name`). */
export function fieldIn(meta: Meta, member: string) {
	const id = listedId(meta, member);
	return sourceIn(meta, id.slice(0, id.indexOf(".")))?.dimensions.find((d) => d.id === id);
}

/** "Join › Field" for a field one join away, when the viewer's meta has both. */
function joinedLabel(meta: Meta, own: Source | undefined, name: string, field: string) {
	const join = own?.joins.find((j) => j.name === name);
	const target = join && memberIn(sourceIn(meta, join.source), `${join.source}.${field}`);
	return join === undefined || target === undefined ? undefined : `${join.label} › ${target.label}`;
}

/**
 * A member's label for a person: its own, or "Join › Field" for a field one join away. A
 * member the viewer's meta does not have keeps its id, so nothing is hidden.
 */
export function labelOf(meta: Meta, member: string): string {
	const ref = parseMemberId(member);
	if (ref === undefined) return member;
	const own = sourceIn(meta, ref.source);
	if (ref.join === undefined) return memberIn(own, member)?.label ?? member;
	return joinedLabel(meta, own, ref.join, ref.name) ?? member;
}

/**
 * An entry of a query by its id, for a person: a measure's own label or its field's, a group's
 * field, or a calc's name. An id the query does not have is shown as it is.
 */
export function entryLabelOf(meta: Meta, query: StoredQuery | undefined, id: string): string {
	if (query === undefined) return id;
	const measure = query.measures.find((m) => m.id === id);
	if (measure !== undefined) return measure.label ?? labelOf(meta, measure.measure);
	const group = (query.dimensions ?? []).find((d) => d.id === id);
	if (group !== undefined) return group.label ?? labelOf(meta, group.member);
	return (query.calc ?? []).find((c) => c.id === id)?.label ?? id;
}

/**
 * A label as it reads inside a sentence: a word written as a name ("Assignee") lower-cased, an
 * acronym or a word with its own capitals (CSAT, iOS) kept as written.
 */
export const inSentence = (label: string) =>
	label.replaceAll(/\p{L}+/gu, (word) =>
		/^\p{Lu}\p{Ll}*$/u.test(word) ? word.toLowerCase() : word,
	);

/** The viewer's meta as the builder reads it, with the host's words for a title that follows the widget. */
export type BuilderMeta = Meta & { titleOf?: (parts: TitleParts) => string };

/** A title from what the widget shows, in the host's words: "Tasks by assignee name". */
export function fittingTitle(meta: BuilderMeta, query: StoredQuery | undefined): string {
	if (query === undefined) return "";
	const measures = query.measures.map((m) => m.label ?? labelOf(meta, m.measure));
	const groups = (query.dimensions ?? []).map((d) =>
		inSentence((d.label ?? labelOf(meta, d.member)).replace(" › ", " ")),
	);
	const grain = query.time?.grain;
	return (meta.titleOf ?? englishTitle)({
		measures,
		groups,
		...(grain === undefined ? {} : { grain }),
	});
}

const OPS = { "+": "+", "-": "−", "*": "×", "/": "÷" } as const;

/**
 * A formula in words, from the labels of what it reads: "(Tasks ÷ Tasks (all rows)) × 100".
 * `labelOfRef` names an entry of the query; `refOf` names the other rows a ref can read.
 */
export function formulaText(
	node: StoredFormulaNode,
	labelOfRef: (id: string) => string,
	refOf: Record<RefOf, string>,
	nested = false,
): string {
	if ("lit" in node) return String(node.lit);
	if ("ref" in node) {
		const label = labelOfRef(node.ref);
		return node.of === undefined ? label : `${label} (${refOf[node.of]})`;
	}
	if (node.op === "abs") return `|${formulaText(node.args[0], labelOfRef, refOf)}|`;
	const [a, b] = node.args;
	const text = `${formulaText(a, labelOfRef, refOf, true)} ${OPS[node.op]} ${formulaText(b, labelOfRef, refOf, true)}`;
	return nested ? `(${text})` : text;
}
