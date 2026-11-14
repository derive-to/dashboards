import type { CubeJoin } from "./cube-schema";
import { IDENT } from "./draft";

/** `{CUBE}.col`, `${CUBE}.col`, `{orders}.col`, or a bare `col`: the column a member's sql reads. */
const COLUMN = /^\s*(?:\$?\{(\w+)\}\.)?(\w+)\s*$/u;
/** One side of a join's condition: `{cube}.column` (a column) or `{cube.member}` (a member). */
const SIDE = /^\s*\$?\{(\w+)\}\.(\w+)\s*$|^\s*\$?\{(\w+)\.(\w+)\}\s*$/u;

const own = (ref: string | undefined, cube: string) =>
	ref === undefined || ref === "CUBE" || ref === "TABLE" || ref === cube;

/** The plain column a member's sql reads, or nothing for any other SQL expression. */
export function columnIn(sql: string, cube: string): string | undefined {
	const match = COLUMN.exec(sql);
	const column = match?.[2];
	return match !== null && own(match[1], cube) && column !== undefined && IDENT.test(column)
		? column
		: undefined;
}

type Side = { cube: string; column: string };
/** A member's column in a cube, by the member's name. */
export type MemberColumn = (cube: string, member: string) => string | undefined;

function sideOf(text: string, cube: string, member: MemberColumn): Side | undefined {
	const match = SIDE.exec(text);
	if (match === null) return undefined;
	const [, colCube, column, memCube, name] = match;
	const ref = colCube ?? memCube ?? "";
	const named = own(ref, cube) ? cube : ref;
	const found = column ?? (name === undefined ? undefined : member(named, name));
	return found === undefined ? undefined : { cube: named, column: found };
}

/**
 * A join's condition as column pairs, [this cube's column, the target's], when it is equalities
 * of columns joined by AND; nothing for any other condition.
 */
export function joinOn(
	join: CubeJoin,
	cube: string,
	member: MemberColumn,
): [string, string][] | undefined {
	const pairs = join.sql.split(/\s+and\s+/iu).map((part): [string, string] | undefined => {
		const sides = part.split("=");
		if (sides.length !== 2) return undefined;
		const [a, b] = sides.map((s) => sideOf(s, cube, member));
		if (a === undefined || b === undefined) return undefined;
		const [mine, theirs] = a.cube === cube ? [a, b] : [b, a];
		return mine.cube === cube && theirs.cube === join.name
			? [mine.column, theirs.column]
			: undefined;
	});
	return pairs.every((p): p is [string, string] => p !== undefined) ? pairs : undefined;
}

/** Cube's relationship names, old and new, as the model's; one_to_many is not a join it imports. */
export const RELATIONSHIPS: Record<string, "many_to_one" | "one_to_one"> = {
	many_to_one: "many_to_one",
	belongs_to: "many_to_one",
	manyToOne: "many_to_one",
	belongsTo: "many_to_one",
	one_to_one: "one_to_one",
	has_one: "one_to_one",
	oneToOne: "one_to_one",
	hasOne: "one_to_one",
};
