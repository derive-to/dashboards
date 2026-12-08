import type { Issue } from "../../types/primitives";
import type { Model } from "../types";
import { issue, type Path } from "./issues";

// The model's shape, checked before anything reads it: a kind, merge or storage that does not
// exist, or a field a kind needs, is named here, so a model from JSON or JavaScript (where the
// types do not reach) is refused with every problem listed rather than crashing a later check.

const MEASURE_KINDS = ["count", "sum", "min", "max", "avg", "percentile", "ratio"];
const MERGES = ["sum", "min", "max", "none"];
const PERCENTILES = [50, 75, 90, 95, 99];
const DIMENSION_KINDS = ["string", "number", "boolean", "time", "ref", "bucket", "expr"];
const STORAGES = ["timestamptz", "date", "epoch_ms", "epoch_s", "text_parseable"];

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null;
const known = (list: readonly unknown[], value: unknown) => list.includes(value);
const shape = (path: Path, message: string) => issue("MODEL_SHAPE", path, message);
const oneOf = (list: readonly unknown[]) => list.map((v) => JSON.stringify(v)).join(", ");

/** A field whose value is one of a list, and what such a value is called. */
type Choice = { field: string; what: string; list: readonly unknown[] };

const MEASURE_KIND: Choice = { field: "kind", what: "measure kind", list: MEASURE_KINDS };
const MERGE: Choice = { field: "merge", what: "merge", list: MERGES };
const DIMENSION_KIND: Choice = { field: "kind", what: "dimension kind", list: DIMENSION_KINDS };

/** A field that is one of a list: named as missing when it is, else its value is named. */
function oneOfField(m: Loose, { field, what, list }: Choice, path: Path): Issue[] {
	const value = m[field];
	if (known(list, value)) return [];
	const message =
		value === undefined
			? `"${field}" is missing: one of ${oneOf(list)}.`
			: `${JSON.stringify(value)} is not a ${what}: ${oneOf(list)}.`;
	return [shape([...path, field], message)];
}

/** Fields a kind needs, each named when missing. */
function needs(m: Loose, fields: readonly string[], path: Path): Issue[] {
	return fields.flatMap((f) =>
		m[f] === undefined ? [shape([...path, f], `A ${String(m["kind"])} needs "${f}".`)] : [],
	);
}

function unitShape(unit: unknown, path: Path): Issue[] {
	return unit === undefined || typeof unit === "string"
		? []
		: [shape([...path, "unit"], 'A measure unit is a string, such as "USD".')];
}

const BETTER = ["higher", "lower"];

/** Which way is better, when a measure says: a renderer colours a change by it, so it must be one it reads. */
function betterShape(better: unknown, path: Path): Issue[] {
	return better === undefined || known(BETTER, better)
		? []
		: [shape([...path, "better"], 'A measure\'s better is "higher" or "lower".')];
}

function measureShape(m: unknown, path: Path): Issue[] {
	if (!isObject(m)) return [shape(path, "A measure is an object.")];
	const kind = oneOfField(m, MEASURE_KIND, path);
	if (kind.length > 0) return kind;
	return [...kindShape(m, path), ...betterShape(m["better"], path)];
}

/** The fields a measure's kind needs, and the values they may take. */
function kindShape(m: Loose, path: Path): Issue[] {
	if (m["kind"] === "ratio") return needs(m, ["numerator", "denominator"], path);
	const merge = oneOfField(m, MERGE, path);
	if (m["kind"] === "count") return merge;
	const fields = m["kind"] === "percentile" ? ["of", "p"] : ["of", "numeric"];
	const p =
		m["kind"] === "percentile" && m["p"] !== undefined && !known(PERCENTILES, m["p"])
			? [shape([...path, "p"], `A percentile is one of ${oneOf(PERCENTILES)}.`)]
			: [];
	return [...merge, ...needs(m, fields, path), ...p, ...unitShape(m["unit"], path)];
}

function storageShape(storage: unknown, path: Path): Issue[] {
	if (typeof storage === "string" && known(STORAGES, storage)) return [];
	if (isObject(storage) && ("timestamp" in storage || "iso_utc_fixed" in storage)) return [];
	return [
		shape(
			path,
			`${JSON.stringify(storage)} is not a time storage: ${oneOf(STORAGES)}, { timestamp: { zone, ... } } or { iso_utc_fixed: { ... } }.`,
		),
	];
}

const DIMENSION_NEEDS: Record<string, readonly string[]> = {
	string: ["column"],
	number: ["column"],
	boolean: ["column"],
	time: ["column", "storage"],
	ref: ["join", "label"],
	bucket: ["of", "edges", "labels"],
	expr: ["expr", "type"],
};

function dimensionShape(d: unknown, path: Path): Issue[] {
	if (!isObject(d)) return [shape(path, "A dimension is an object.")];
	const kind = d["kind"];
	const unknown = oneOfField(d, DIMENSION_KIND, path);
	if (typeof kind !== "string" || unknown.length > 0) return unknown;
	const missing = needs(d, DIMENSION_NEEDS[kind] ?? [], path);
	if (missing.length > 0) return missing;
	if (kind === "time") return storageShape(d["storage"], [...path, "storage"]);
	return [];
}

/** Every member of every source whose shape is wrong, before any check reads it. */
export function shapeIssues(model: Model): Issue[] {
	const sources: unknown = model.sources;
	if (!isObject(sources)) return [shape(["sources"], "A model's sources are an object, by name.")];
	return Object.entries(sources).flatMap(([name, source]) => {
		const path: Path = ["sources", name];
		if (!isObject(source)) return [shape(path, "A source is an object.")];
		const measures = isObject(source["measures"]) ? source["measures"] : {};
		const dimensions = isObject(source["dimensions"]) ? source["dimensions"] : {};
		return [
			...needs({ kind: "source", ...source }, ["in", "key", "measures", "dimensions"], path),
			...Object.entries(measures).flatMap(([m, def]) =>
				measureShape(def, [...path, "measures", m]),
			),
			...Object.entries(dimensions).flatMap(([d, def]) =>
				dimensionShape(def, [...path, "dimensions", d]),
			),
			...hintShape(source, path),
		];
	});
}

/** Each entry of `records.order` is a field and a direction: `["createdAt", "desc"]`. */
function orderShape(order: unknown, path: Path): Issue[] {
	if (!Array.isArray(order)) return [];
	return order.flatMap((entry: unknown, i) =>
		Array.isArray(entry) &&
		entry.length === 2 &&
		typeof entry[0] === "string" &&
		(entry[1] === "asc" || entry[1] === "desc")
			? []
			: [
					shape(
						[...path, i],
						'Each order entry is a field and a direction: ["createdAt", "desc"].',
					),
				],
	);
}

/**
 * A source's `records` (its lists), `noun` (its two words) and `description` (a sentence), shaped
 * so later checks, and the page that lists the source, can read them.
 */
function hintShape(source: Loose, path: Path): Issue[] {
	const records = source["records"];
	const noun = source["noun"];
	const description = source["description"];
	const list = (key: string) =>
		isObject(records) && records[key] !== undefined && !Array.isArray(records[key])
			? [shape([...path, "records", key], `records.${key} is a list.`)]
			: [];
	const words =
		isObject(noun) && typeof noun["one"] === "string" && typeof noun["other"] === "string";
	return [
		...(records === undefined || isObject(records)
			? []
			: [shape([...path, "records"], "records is an object: { title, columns, order, key }.")]),
		...list("columns"),
		...list("order"),
		...orderShape(isObject(records) ? records["order"] : undefined, [...path, "records", "order"]),
		...(noun === undefined || words
			? []
			: [shape([...path, "noun"], 'noun is { one: "order", other: "orders" }.')]),
		...(description === undefined || typeof description === "string"
			? []
			: [shape([...path, "description"], "description is a sentence, as text.")]),
	];
}
