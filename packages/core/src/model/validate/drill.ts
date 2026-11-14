import type { Issue } from "../../types/primitives";
import type { SourceDef } from "../types";
import { type Path, when } from "./issues";

/** Whether a `drill.prefer` entry names a dimension, `join.dimension`, or a join. */
function names(source: SourceDef, entry: string): boolean {
	const [first = "", second, ...rest] = entry.split(".");
	if (rest.length > 0) return false;
	const join = source.joins?.[first] !== undefined;
	return second === undefined ? join || source.dimensions[first] !== undefined : join;
}

/** Each field Breakdown is told to prefer exists. */
export function drillIssues(source: SourceDef, path: Path): Issue[] {
	const prefer = source.drill === false ? [] : (source.drill?.prefer ?? []);
	return prefer.flatMap((entry, i) =>
		when(
			!names(source, entry),
			"DRILL_PREFER_UNKNOWN",
			[...path, "drill", "prefer", i],
			`"${entry}" is not a dimension, a join or a join's dimension of this source.`,
		),
	);
}
