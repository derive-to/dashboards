import type { CalcAlias, DimensionAlias, MeasureAlias } from "./types";

type AnyAlias = MeasureAlias | DimensionAlias | CalcAlias;

/** What an alias names: a measure, a dimension or a calc, and its 0-based position. */
export type AliasPart = { kind: "measure" | "dimension" | "calc"; index: number };

/** Reads an alias: "m2" is the second measure, "d1" the first dimension, "c3" the third calc. The one place an alias is parsed. */
export function aliasPart(alias: AnyAlias): AliasPart {
	const index = Number(alias.slice(1)) - 1;
	if (alias.startsWith("m")) return { kind: "measure", index };
	return { kind: alias.startsWith("d") ? "dimension" : "calc", index };
}

/** A line's alias (`m1`, `c2`) read from text, as a drill names the line clicked; undefined for anything else. */
export function lineAlias(text: string): MeasureAlias | CalcAlias | undefined {
	if (!/^[mc][1-9]\d*$/u.test(text)) return undefined;
	const n = Number(text.slice(1));
	return text.startsWith("m") ? `m${n}` : `c${n}`;
}

/**
 * What a result column's id names: `t` is the time bucket, any other id the query's alias for
 * it. Only for a column drawn before columns carried their `role` (a drill link sealed by an
 * earlier release); every other reader reads the role.
 */
export function idRole(id: string): "time" | AliasPart["kind"] {
	if (id === "t") return "time";
	if (id.startsWith("m")) return "measure";
	return id.startsWith("d") ? "dimension" : "calc";
}
