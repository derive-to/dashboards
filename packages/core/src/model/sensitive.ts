import { isDrillField, memberIdOf, sourceOf } from "./member";
import { type ColumnAt, type MemberReads, memberReads, sameColumn } from "./reads";
import type { Model } from "./types";

/**
 * The one rule of `sensitive`, and the only file that reads a member's `sensitive` mark
 * (`laws/sensitive.laws.test.ts` holds that). The rule follows the column, not the name:
 *
 * - A column is sensitive when a member marked `sensitive: true` marks it (`reads.ts`): the
 *   columns of its own source it reads, and for a `ref` the columns of its own source its join
 *   matches rows by. A mark never crosses to another source: the label a ref reads, and the
 *   name a field is shown as, are marked on their own source or not at all.
 * - A member answers to every marked member whose column its answers can show: a dimension
 *   shows every column it reads (a joined source's too); a min, max, sum, average or percentile
 *   shows the column it is over; a count, distinct or not, shows none. A marked member answers
 *   to itself.
 * - A viewer may read a member only when the host's `access.sensitive` allows them every member
 *   it answers to (`sensitiveOwners`). So a host that names one member is asked about that one,
 *   whichever field of the same column is read.
 *
 * It is specified in specs/Fields.tla and compared with it case by case in
 * proofs/fields.proof.ts.
 */

const isMarked = (member: MemberReads) => member.meta.sensitive === true;

/** Whether a member's answers can show a column that `marked` marks, or it is `marked` itself. */
const answersTo = (member: MemberReads, marked: MemberReads) =>
	member.id === marked.id ||
	marked.marks.some((kept) => member.shows.some((shown) => sameColumn(kept, shown)));

function readMarks(model: Model) {
	const all = memberReads(model);
	return { all, marked: all.filter((member) => isMarked(member)) };
}

function ownerIndex({ all, marked }: ReturnType<typeof readMarks>) {
	return new Map(
		all.map((member) => [member.id, marked.filter((m) => answersTo(member, m)).map((m) => m.id)]),
	);
}

const marksColumn = (member: MemberReads, at: ColumnAt) =>
	member.marks.some((kept) => sameColumn(kept, at));

export function sensitivityOf(model: Model) {
	let reads: ReturnType<typeof readMarks> | undefined;
	let index: ReturnType<typeof sensitiveIndex> | undefined;
	const members = () => (reads ??= readMarks(model));
	return {
		owners(id: string): readonly string[] {
			index ??= ownerIndex(members());
			return index.get(id) ?? [];
		},
		keptBack(source: string, column: string): boolean {
			const at = { source, column };
			return (
				members().marked.some((m) => marksColumn(m, at)) || hiddenColumn(model, source, column)
			);
		},
	};
}

export type Sensitivity = ReturnType<typeof sensitivityOf>;

/**
 * For every member of the model, by id, the marked members it answers to: the whole rule worked
 * out once, for a caller that asks about many members of one model.
 */
export function sensitiveIndex(model: Model): ReadonlyMap<string, readonly string[]> {
	return ownerIndex(readMarks(model));
}

/**
 * The members marked sensitive that the member `source.name` answers to, by id: a viewer reads
 * it only when the host allows them each one. None for a member that is not sensitive, and for a
 * name that is no member of the model.
 */
export function sensitiveOwners(model: Model, source: string, name: string): readonly string[] {
	return sensitiveIndex(model).get(memberIdOf(source, name)) ?? [];
}

/** Whether a member is sensitive: marked so, or showing a column a marked member reads. */
export const isSensitive = (model: Model, source: string, name: string): boolean =>
	sensitiveOwners(model, source, name).length > 0;

/**
 * The names of a source's members that are sensitive, worked out together: for code that asks
 * about each member of one source in turn.
 */
export function sensitiveNames(model: Model, source: string): ReadonlySet<string> {
	const owners = sensitiveIndex(model);
	const def = sourceOf(model, source);
	const names =
		def === undefined ? [] : [...Object.keys(def.dimensions), ...Object.keys(def.measures)];
	return new Set(names.filter((name) => (owners.get(memberIdOf(source, name)) ?? []).length > 0));
}

/**
 * The marked members that make a column sensitive, by id: a viewer who reads the column some
 * other way than through a member (a row's key, the order a page of rows comes in) must be
 * allowed each of them. It does not matter how the column was marked: by a field on it, an
 * expression over it, or a measure that only counts it.
 */
export function columnOwners(model: Model, source: string, column: string): string[] {
	const at: ColumnAt = { source, column };
	return memberReads(model)
		.filter((member) => isMarked(member) && marksColumn(member, at))
		.map((member) => member.id);
}

/**
 * Whether the host keeps a column back from a list of rows: the column is sensitive
 * (`columnOwners`), or a dimension of the host's own on that very column is `hidden`. A field
 * the library adds for a drill never shows such a column row by row, and a key over one is never
 * carried.
 *
 * `hidden` is a listing flag, not access, and means here what it always has: only a hidden
 * dimension on the column itself keeps it back, never a hidden expression or measure over it. A
 * drill's own hidden fields are not the host keeping anything back.
 */
export function keptBack(model: Model, source: string, column: string): boolean {
	return sensitivityOf(model).keptBack(source, column);
}

function hiddenColumn(model: Model, source: string, column: string): boolean {
	const dimensions = sourceOf(model, source)?.dimensions ?? {};
	return Object.entries(dimensions).some(
		([name, dim]) =>
			!isDrillField(name) && dim.hidden === true && "column" in dim && dim.column === column,
	);
}

/**
 * The host's own members whose answers can show a column, by id: what a viewer must be allowed
 * to read before the column's values reach them some other way (a key carried with a row).
 */
export function membersShowing(model: Model, source: string, column: string): string[] {
	const at: ColumnAt = { source, column };
	return memberReads(model)
		.filter((member) => !isDrillField(member.name))
		.filter((member) => member.shows.some((shown) => sameColumn(shown, at)))
		.map((member) => member.id);
}
