import type { Issue } from "../../types/primitives";
import type { DimensionDef, SourceDef } from "../types";
import { type Path, when } from "./issues";

/** Whether a `drill.prefer` entry names a dimension, `join.dimension`, or a join. */
function names(source: SourceDef, entry: string): boolean {
	const [first = "", second, ...rest] = entry.split(".");
	if (rest.length > 0) return false;
	const join = source.joins?.[first] !== undefined;
	return second === undefined ? join || source.dimensions[first] !== undefined : join;
}

/** A dimension's hints fit it: a format on a number, tones for values it declares. */
function dimensionHintIssues(def: DimensionDef, path: Path): Issue[] {
	const declared = def.kind === "string" && Array.isArray(def.values) ? def.values : [];
	const tones = Object.keys(def.tones ?? {});
	return [
		...when(
			def.buckets !== undefined &&
				(def.kind !== "number" ||
					def.buckets.length === 0 ||
					def.buckets.some((e, i) => i > 0 && e <= (def.buckets?.[i - 1] ?? e))),
			"HINT_INVALID",
			[...path, "buckets"],
			"Bucket edges sit on a number dimension and go up, one after another.",
		),
		...when(
			def.format !== undefined && def.kind !== "number",
			"HINT_INVALID",
			[...path, "format"],
			"A number format sits on a number dimension.",
		),
		...tones.flatMap((value) =>
			when(
				!declared.includes(value),
				"HINT_INVALID",
				[...path, "tones", value],
				`"${value}" is not one of the dimension's declared values.`,
			),
		),
	];
}

/** Each drill and records hint resolves: preferred fields, the records title, tones and formats. */
export function drillIssues(source: SourceDef, path: Path): Issue[] {
	const prefer = source.drill === false ? [] : (source.drill?.prefer ?? []);
	const title = source.records?.title;
	return [
		...prefer.flatMap((entry, i) =>
			when(
				!names(source, entry),
				"DRILL_PREFER_UNKNOWN",
				[...path, "drill", "prefer", i],
				`"${entry}" is not a dimension, a join or a join's dimension of this source.`,
			),
		),
		...when(
			title !== undefined && source.dimensions[title] === undefined,
			"HINT_INVALID",
			[...path, "records", "title"],
			`There is no dimension named "${title ?? ""}".`,
		),
		...Object.entries(source.dimensions).flatMap(([name, def]) =>
			dimensionHintIssues(def, [...path, "dimensions", name]),
		),
	];
}
