import type { Issue } from "../../types/primitives";
import { tenantEntry, tenantKeys } from "../defaults";
import { DRILL_FIELD_PREFIX, isDrillField, joinSteps } from "../member";
import type { Sensitivity } from "../sensitive";
import type { Model, SourceDef } from "../types";
import { drillIssues } from "./drill";
import { modelFilterIssues } from "./filter";
import { issue, nameIssues, type Path, when } from "./issues";
import { keptWords } from "./kept";
import { dimensionIssues, measureIssues } from "./members";
import { policyBindingIssues } from "./policy";
import { viaJoinIssues } from "./via";

export type SourceCheck = {
	model: Model;
	name: string;
	source: SourceDef;
	sensitivity: Sensitivity;
};

export function sourceIssues(check: SourceCheck): Issue[] {
	const { model, name, source } = check;
	const path: Path = ["sources", name];
	return [
		...nameIssues(name, path),
		...readsIssues(source, path),
		...when(!source.in, "CONNECTION_MISSING", [...path, "in"], "A source needs a connection."),
		...when(!source.key?.length, "KEY_MISSING", [...path, "key"], "A source needs a unique key."),
		...joinIssues(model, name, source, path),
		...pathIssues(check),
		...tenantIssues(model, source, [...path, "tenant"]),
		...policyBindingIssues(model, name, source),
		...filterIssues(model, name, source, path),
		...memberIssues(model, name, source, path),
		...timeIssues(source, [...path, "time"]),
		...recordIssues(check, [...path, "records"]),
		...drillIssues(check, path),
	];
}

/** One SELECT, optionally behind WITH; a trailing semicolon is allowed, none inside. */
const QUERY = /^\s*(?:select|with)\b[^;]*;?\s*$/iu;
/** A placeholder: it would bind to one of the engine's own parameters. */
const PLACEHOLDER = /\$\d/u;

/** What a source reads: a table (its own name unless it says), or one query of the host's own; never both. */
function readsIssues(source: SourceDef, path: Path): Issue[] {
	const { table, sql } = source;
	if (sql === undefined)
		return when(table === "", "TABLE_EMPTY", [...path, "table"], "The table name is empty.");
	return [
		...when(
			table !== undefined,
			"TABLE_AND_SQL",
			[...path, "sql"],
			"Give a table or sql, not both.",
		),
		...when(
			source.schema !== undefined,
			"TABLE_AND_SQL",
			[...path, "schema"],
			"A source's sql names its own schemas; drop schema.",
		),
		...when(
			!QUERY.test(sql),
			"SQL_NOT_A_QUERY",
			[...path, "sql"],
			"Give one SELECT (or WITH ... SELECT) statement, with no semicolon inside it.",
		),
		...when(
			PLACEHOLDER.test(sql),
			"SQL_NOT_A_QUERY",
			[...path, "sql"],
			"A source's sql takes no parameters ($1, $2, ...): it is the same for every request, and the tenant and viewer are applied on top of it.",
		),
	];
}

function pathIssues({ model, name, source }: SourceCheck) {
	return Object.entries(source.paths ?? {}).flatMap(([key, path]) => {
		const steps = joinSteps(model.sources, name, key) ?? [];
		const sources = new Set([name, ...steps.map((j) => j.to)]);
		const at = ["sources", name, "paths", key];
		return [
			...nameIssues(key, at),
			...clashIssues(key, source.joins, "join", at),
			...clashIssues(key, source.dimensions, "dimension", at),
			...clashIssues(key, source.measures, "measure", at),
			...when(
				steps.length < 2 || steps.at(-1)?.to !== path.to || sources.size !== steps.length + 1,
				"JOIN_TARGET_UNKNOWN",
				at,
				"A path must reach its target through at least two direct to-one joins without revisiting a source.",
			),
		];
	});
}

function joinIssues(model: Model, name: string, source: SourceDef, path: Path): Issue[] {
	return Object.entries(source.joins ?? {}).flatMap(([joinName, join]) => {
		const at = [...path, "joins", joinName];
		const target = model.sources[join.to];
		return [
			...nameIssues(joinName, at),
			...when(
				!target,
				"JOIN_TARGET_UNKNOWN",
				[...at, "to"],
				`There is no source named "${join.to}".`,
			),
			...when(
				target !== undefined && target.in !== source.in,
				"JOIN_ACROSS_CONNECTIONS",
				[...at, "to"],
				`"${name}" and "${join.to}" are on different connections and cannot be joined.`,
			),
			...when(!join.on?.length, "JOIN_ON_EMPTY", [...at, "on"], "A join needs a column pair."),
		];
	});
}

/** Once the model has tenant keys, every source must say how it is tied to them. */
function tenantIssues(model: Model, source: SourceDef, path: Path): Issue[] {
	const tenant = source.tenant;
	const keys = tenantKeys(model);
	if (tenant === undefined)
		return when(
			keys.length > 0,
			"TENANT_BINDING_MISSING",
			path,
			"The model has tenant keys, so every source must say how it is tied to them (or that it is shared).",
		);
	if ("via" in tenant) return viaJoinIssues(source, tenant.via, [...path, "via"]);
	if (!("columns" in tenant)) return sharedIssues(tenant, path);
	return [
		...keys.flatMap((key) =>
			when(
				(tenantEntry(tenant.columns, key) ?? "") === "",
				"TENANT_COLUMN_MISSING",
				[...path, "columns", key],
				`No column is given for the tenant key "${key}".`,
			),
		),
		...Object.keys(tenant.columns).flatMap((key) =>
			when(
				!keys.includes(key),
				"TENANT_KEY_UNKNOWN",
				[...path, "columns", key],
				`"${key}" is not a tenant key of the model.`,
			),
		),
	];
}

/**
 * A source is shared by saying `shared: true`. The engine reads the field's presence, so
 * `shared: false` would read as shared and drop the tenant filter: it is refused.
 */
function sharedIssues(tenant: { shared: unknown }, path: Path): Issue[] {
	return when(
		tenant.shared !== true,
		"MODEL_SHAPE",
		[...path, "shared"],
		"A shared source says shared: true. To tie it to a tenant, give columns or via in its place.",
	);
}

function filterIssues(model: Model, name: string, source: SourceDef, path: Path): Issue[] {
	return [
		...(source.where ? modelFilterIssues(model, name, source.where, [...path, "where"]) : []),
		...Object.entries(source.segments ?? {}).flatMap(([segment, filter]) =>
			modelFilterIssues(model, name, filter, [...path, "segments", segment]),
		),
	];
}

function clashIssues(name: string, taken: object | undefined, what: string, path: Path): Issue[] {
	const clash = taken !== undefined && name in taken;
	return when(clash, "MEMBER_NAME_CLASH", path, `"${name}" is also a ${what}.`);
}

/**
 * A member's name never starts as the fields a drill adds itself do: a name tells whose a field
 * is, so the host is never asked about one of the library's, nor the library's rules for its own
 * fields applied to one of the host's.
 */
function ownNameIssues(name: string, path: Path): Issue[] {
	return when(
		isDrillField(name),
		"NAME_INVALID",
		path,
		`"${name}" starts with "${DRILL_FIELD_PREFIX}", which the library keeps for the fields a drill adds itself; pick another name.`,
	);
}

function memberIssues(model: Model, name: string, source: SourceDef, path: Path): Issue[] {
	const dimensions = Object.entries(source.dimensions ?? {}).flatMap(([dimName, dim]) => {
		const at = [...path, "dimensions", dimName];
		return [
			...nameIssues(dimName, at),
			...ownNameIssues(dimName, at),
			...clashIssues(dimName, source.measures, "measure", at),
			...clashIssues(dimName, source.joins, "join", at),
			...dimensionIssues(model, source, dim, at),
		];
	});
	const measures = Object.entries(source.measures ?? {}).flatMap(([measureName, measure]) => {
		const at = [...path, "measures", measureName];
		return [
			...nameIssues(measureName, at),
			...ownNameIssues(measureName, at),
			...clashIssues(measureName, source.joins, "join", at),
			...measureIssues(model, name, measure, at),
		];
	});
	return [...dimensions, ...measures];
}

function timeIssues(source: SourceDef, path: Path): Issue[] {
	if (source.time === undefined) return [];
	const time = source.dimensions?.[source.time];
	if (!time) return [issue("TIME_UNKNOWN", path, `There is no dimension named "${source.time}".`)];
	return when(
		time.kind !== "time",
		"TIME_NOT_TIME",
		path,
		`"${source.time}" is not a time dimension.`,
	);
}

function recordIssues({ name, source, sensitivity }: SourceCheck, path: Path): Issue[] {
	const records = source.records;
	if (!records) return [];
	const unknown = (column: string, at: Path) =>
		when(
			!source.dimensions?.[column],
			"RECORD_COLUMN_UNKNOWN",
			at,
			`There is no dimension named "${column}".`,
		);
	// The rows behind a tile are shown to everyone who sees the tile, so a records column, or
	// one they are ordered by (the order shows its ranking), is never one the model keeps from
	// some viewers.
	const shown = (column: string, at: Path) => {
		const def = source.dimensions?.[column];
		const kept =
			def === undefined ? undefined : keptWords(sensitivity, { source: name, name: column }, def);
		return kept === undefined
			? []
			: [
					issue(
						"RECORD_COLUMN_SENSITIVE",
						at,
						`"${column}" ${kept}, so the records cannot show or be ordered by it: they are shown to everyone who sees the tile.`,
					),
				];
	};
	return [
		...(records.columns ?? []).flatMap((column, i) => [
			...unknown(column, [...path, "columns", i]),
			...shown(column, [...path, "columns", i]),
		]),
		...(records.order ?? []).flatMap(([column], i) => [
			...unknown(column, [...path, "order", i]),
			...shown(column, [...path, "order", i]),
		]),
	];
}
