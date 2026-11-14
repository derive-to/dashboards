import type { Issue } from "../../types/primitives";
import { parseMemberId } from "../member";
import type { DimensionDef, SourceDef } from "../types";
import { type Path, when } from "./issues";

/** Whether a `drill.prefer` entry names a dimension, `join.dimension`, or a join. */
function names(source: SourceDef, entry: string): boolean {
	// An entry is a member id without its source: read by the member-id owner under a stand-in.
	const ref = parseMemberId(`source.${entry}`);
	if (ref === undefined) return false;
	if (ref.join !== undefined) return source.joins?.[ref.join] !== undefined;
	return source.dimensions[ref.name] !== undefined || source.joins?.[ref.name] !== undefined;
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

/** The keys a `records` hint may have; `link` was removed (routes live in `itemLinks`). */
const RECORDS_KEYS: Readonly<Record<string, true>> = Object.freeze({
	order: true,
	columns: true,
	title: true,
	key: true,
});

/** A `records` hint has only its own keys, a `key` of "expose" or "hide", and a title a list may show. */
function recordsIssues(source: SourceDef, path: Path): Issue[] {
	const records: object | undefined = source.records;
	if (records === undefined) return [];
	const at = [...path, "records"];
	const title = source.records?.title;
	const titled = title === undefined ? undefined : source.dimensions[title];
	const key: unknown = source.records?.key;
	return [
		...Object.keys(records).flatMap((k) =>
			when(
				!Object.hasOwn(RECORDS_KEYS, k),
				"MODEL_SHAPE",
				[...at, k],
				k === "link"
					? "records.link was removed: pass itemLinks to deriveDashboards and the React UI instead."
					: `records has no "${k}": it takes order, columns, title and key.`,
			),
		),
		...when(
			key !== undefined && key !== "expose" && key !== "hide",
			"HINT_INVALID",
			[...at, "key"],
			`records.key is "expose" or "hide", not ${JSON.stringify(key)}.`,
		),
		...when(
			titled !== undefined && (titled.sensitive === true || titled.hidden === true),
			"HINT_INVALID",
			[...at, "title"],
			"A records title is never a sensitive or hidden field: it shows on every item.",
		),
	];
}

/** Each drill and records hint resolves: preferred fields, the records title, tones and formats. */
export function drillIssues(source: SourceDef, path: Path): Issue[] {
	const prefer = source.drill === false ? [] : (source.drill?.prefer ?? []);
	const title = source.records?.title;
	return [
		...recordsIssues(source, path),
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
