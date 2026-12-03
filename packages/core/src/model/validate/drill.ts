import type { Issue } from "../../types/primitives";
import { memberIdOf, parseMemberId, resolveDimension } from "../member";
import type { DimensionDef, Model, SourceDef } from "../types";
import { issue, type Path, when } from "./issues";
import { keptWords } from "./kept";

/** Whether a `drill.prefer` entry names a dimension, `join.dimension`, or a join. */
function names(source: SourceDef, entry: string): boolean {
	// An entry is a member id without its source: read by the member-id owner under a stand-in.
	const ref = parseMemberId(`source.${entry}`);
	if (ref === undefined) return false;
	if (ref.join !== undefined) return source.joins?.[ref.join] !== undefined;
	return source.dimensions[ref.name] !== undefined || source.joins?.[ref.name] !== undefined;
}

/**
 * A field `drill.prefer` names by itself is one a drill may offer: never a hidden one, nor a
 * sensitive one (marked so, or reading a sensitive member's column), which a drill offers to
 * nobody. It is refused as a records column of the same kind is (`RECORD_COLUMN_SENSITIVE`):
 * passed over in silence, the model would say to prefer a field that never shows.
 */
function shutIssues(model: Model, name: string, entry: string, path: Path): Issue[] {
	const id = memberIdOf(name, entry);
	const resolved = resolveDimension(model, name, id);
	const field = parseMemberId(id)?.name;
	if (resolved === undefined || field === undefined) return [];
	const kept = keptWords(model, { source: resolved.source, name: field }, resolved.dimension);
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
function preferIssues(
	at: { model: Model; name: string; source: SourceDef },
	entry: string,
	path: Path,
): Issue[] {
	const { model, name, source } = at;
	if (!names(source, entry))
		return [
			issue(
				"DRILL_PREFER_UNKNOWN",
				path,
				`"${entry}" is not a dimension, a join or a join's dimension of this source.`,
			),
		];
	// A join stands for every field of it a drill may offer, so for none of those it leaves out.
	if (source.joins?.[entry] !== undefined) return [];
	return shutIssues(model, name, entry, path);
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
function recordsIssues(model: Model, name: string, source: SourceDef, path: Path): Issue[] {
	if (source.records === undefined) return [];
	const at = [...path, "records"];
	const title = source.records?.title;
	const titled = title === undefined ? undefined : source.dimensions[title];
	const key: unknown = source.records?.key;
	return [
		...when(
			key !== undefined && key !== "expose" && key !== "hide",
			"HINT_INVALID",
			[...at, "key"],
			`records.key is "expose" or "hide", not ${JSON.stringify(key)}.`,
		),
		...when(
			title !== undefined &&
				titled !== undefined &&
				keptWords(model, { source: name, name: title }, titled) !== undefined,
			"HINT_INVALID",
			[...at, "title"],
			"A records title is never a sensitive or hidden field, nor one that reads a sensitive field's column: it shows on every item.",
		),
	];
}

/** Each drill and records hint resolves: preferred fields, the records title, tones and formats. */
export function drillIssues(model: Model, name: string, source: SourceDef, path: Path): Issue[] {
	const prefer = source.drill === false ? [] : (source.drill?.prefer ?? []);
	const title = source.records?.title;
	return [
		...recordsIssues(model, name, source, path),
		...prefer.flatMap((entry, i) =>
			preferIssues({ model, name, source }, entry, [...path, "drill", "prefer", i]),
		),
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
