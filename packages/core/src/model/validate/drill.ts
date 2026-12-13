import type { Issue } from "../../types/primitives";
import { memberIdOf, parseMemberId, resolveDimension } from "../member";
import type { DimensionDef, SourceDef } from "../types";
import { issue, type Path, when } from "./issues";
import { keptWords } from "./kept";
import type { SourceCheck } from "./source";

/** Whether a `drill.prefer` entry names a dimension, `join.dimension`, or a join. */
function names(source: SourceDef, entry: string): boolean {
	// An entry is a member id without its source: read by the member-id owner under a stand-in.
	const ref = parseMemberId(`source.${entry}`);
	if (ref === undefined) return false;
	const name = ref.join ?? ref.name;
	return (
		(ref.join === undefined && source.dimensions[name] !== undefined) ||
		source.joins?.[name] !== undefined ||
		source.paths?.[name] !== undefined
	);
}

/**
 * A field `drill.prefer` names by itself is one a drill may offer: never a hidden one, nor a
 * sensitive one (marked so, or reading a sensitive member's column), which a drill offers to
 * nobody. It is refused as a records column of the same kind is (`RECORD_COLUMN_SENSITIVE`):
 * passed over in silence, the model would say to prefer a field that never shows.
 */
function shutIssues({ model, name, sensitivity }: SourceCheck, entry: string, path: Path): Issue[] {
	const id = memberIdOf(name, entry);
	const resolved = resolveDimension(model, name, id);
	const field = parseMemberId(id)?.name;
	if (resolved === undefined || field === undefined) return [];
	const kept = keptWords(sensitivity, { source: resolved.source, name: field }, resolved.dimension);
	return kept === undefined
		? []
		: [
				issue(
					"DRILL_PREFER_SENSITIVE",
					path,
					`"${entry}" ${kept}, so a drill offers it to nobody. Take it out of drill.prefer.`,
				),
			];
}

/** One `drill.prefer` entry of the source named: it resolves, and to what a drill may offer. */
function preferIssues(check: SourceCheck, entry: string, path: Path): Issue[] {
	const { source } = check;
	if (!names(source, entry))
		return [
			issue(
				"DRILL_PREFER_UNKNOWN",
				path,
				`"${entry}" is not a dimension, a join or a join's dimension of this source.`,
			),
		];
	// A join stands for every field of it a drill may offer, so for none of those it leaves out.
	if (source.joins?.[entry] !== undefined || source.paths?.[entry] !== undefined) return [];
	return shutIssues(check, entry, path);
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

/**
 * A `records` hint has a `key` of "expose" or "hide", and a title a list may show. A field it
 * does not have is named by the field check (`known.ts`).
 */
function recordsIssues({ sensitivity, name, source }: SourceCheck, path: Path): Issue[] {
	if (source.records === undefined) return [];
	const at = [...path, "records"];
	const title = source.records?.title;
	const titled = title === undefined ? undefined : source.dimensions[title];
	const key: unknown = source.records?.key;
	const time: unknown = source.records.time;
	return [
		...when(
			time !== undefined && time !== "member",
			"HINT_INVALID",
			[...at, "time"],
			'records.time can be "member" or left out.',
		),
		...when(
			key !== undefined && key !== "expose" && key !== "hide",
			"HINT_INVALID",
			[...at, "key"],
			`records.key is "expose" or "hide", not ${JSON.stringify(key)}.`,
		),
		...when(
			title !== undefined &&
				titled !== undefined &&
				keptWords(sensitivity, { source: name, name: title }, titled) !== undefined,
			"HINT_INVALID",
			[...at, "title"],
			"A records title is never a sensitive or hidden field, nor one that reads a sensitive field's column: it shows on every item.",
		),
	];
}

/** Each drill and records hint resolves: preferred fields, the records title, tones and formats. */
export function drillIssues(check: SourceCheck, path: Path): Issue[] {
	const { source } = check;
	const prefer = source.drill === false ? [] : (source.drill?.prefer ?? []);
	const title = source.records?.title;
	return [
		...recordsIssues(check, path),
		...prefer.flatMap((entry, i) => preferIssues(check, entry, [...path, "drill", "prefer", i])),
		...when(
			title !== undefined && source.dimensions[title] === undefined,
			"HINT_INVALID",
			[...path, "records", "title"],
			`There is no dimension named "${title ?? ""}".`,
		),
		...Object.entries(source.dimensions).flatMap(([dimension, def]) =>
			dimensionHintIssues(def, [...path, "dimensions", dimension]),
		),
	];
}
