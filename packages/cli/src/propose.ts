import {
	type DbSchema,
	type DimensionDef,
	type MeasureDef,
	type Model,
	memberLabel,
	type SourceDef,
} from "@derive-to/dashboards-core";

type Table = DbSchema["tables"][number];
type Column = Table["columns"][number];

/** A model `init` proposes, and what a person must confirm before using it. */
export type Proposal = { model: Model; notes: string[] };

const camel = (snake: string) =>
	snake.replaceAll(/_([a-z0-9])/gu, (_m, c: string) => c.toUpperCase());
const IDENT = /^[A-Za-z][A-Za-z0-9_]*$/u;

/** The table's key: its primary key, else its first full unique key. */
function keyOf(table: Table): readonly string[] | undefined {
	const keys = table.keys.filter((k) => k.where === undefined);
	return (keys.find((k) => k.primary) ?? keys[0])?.columns;
}

type Join = {
	name: string;
	to: string;
	on: [string, string][];
	required: boolean;
	unique: boolean;
};

/**
 * Whether a foreign key points at the table the source of its name reads (`read`: that table, by
 * name). A source is named by its table alone, so a key into another schema's table of that name
 * (`auth.users`, when `users` reads `public.users`) is no join to it, and neither is a key into
 * a table no source reads. A connection that names no schema is taken at the name.
 */
function joinable(fk: Table["foreignKeys"][number], read: ReadonlyMap<string, Table>) {
	const target = read.get(fk.references.table);
	if (target === undefined) return false;
	const { schema } = fk.references;
	return schema === undefined || target.schema === undefined || target.schema === schema;
}

/** Each foreign key as a join: `project_id` is the join `project`, one row per fact row. */
function joinsOf(table: Table, read: ReadonlyMap<string, Table>): Join[] {
	const named = new Map<string, Join>();
	for (const fk of table.foreignKeys.filter((f) => joinable(f, read))) {
		const [only] = fk.columns;
		const base =
			fk.columns.length === 1 && only?.endsWith("_id") === true
				? only.slice(0, -3)
				: fk.references.table;
		const name = named.has(base) ? `${base}_${named.size}` : base;
		const required = fk.columns.every(
			(c) => table.columns.find((col) => col.name === c)?.nullable === false,
		);
		const unique = table.keys.some(
			(k) =>
				k.where === undefined &&
				k.columns.length === fk.columns.length &&
				k.columns.every((c) => fk.columns.includes(c)),
		);
		named.set(name, {
			name,
			to: fk.references.table,
			on: fk.columns.map((c, i) => [c, fk.references.columns[i] ?? c]),
			required,
			unique,
		});
	}
	return [...named.values()];
}

function dimensionOf(column: Column, notes: string[], table: string): DimensionDef | undefined {
	if (column.type === "text")
		return {
			kind: "string",
			column: column.name,
			collation: column.collation === "citext" ? "ci" : "binary",
		};
	if (column.type === "boolean") return { kind: "boolean", column: column.name };
	if (column.type === "timestamptz" || column.type === "date")
		return { kind: "time", column: column.name, storage: column.type };
	if (column.type === "timestamp") {
		notes.push(
			`${table}.${column.name} has no time zone; it is read as UTC. Confirm the zone it was written in.`,
		);
		return {
			kind: "time",
			column: column.name,
			storage: { timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "shift_forward" } },
		};
	}
	if (column.type === "integer" || (column.type === "bigint" && !column.name.endsWith("_cents")))
		return { kind: "number", column: column.name };
	return undefined;
}

function measureOf(column: Column): MeasureDef | undefined {
	const label = `Total ${memberLabel(camel(column.name)).toLowerCase()}`;
	if (column.type === "numeric" && column.precision !== undefined)
		return {
			kind: "sum",
			of: column.name,
			numeric: { scale: column.scale ?? 0, stored: "decimal" },
			merge: "sum",
			label,
		};
	if ((column.type === "bigint" || column.type === "integer") && column.name.endsWith("_cents"))
		return {
			kind: "sum",
			of: column.name,
			numeric: { scale: 2, stored: "minor_units" },
			merge: "sum",
			label: `Total ${memberLabel(camel(column.name.slice(0, -6))).toLowerCase()}`,
		};
	if (column.type === "float")
		return { kind: "sum", of: column.name, numeric: "float", merge: "sum", label };
	return undefined;
}

/** A source to be: its table, key and joins, and the table's schema where its name does not say it. */
/** A source to be: `schema` and `shared` are given where more than one schema holds its table's name. */
type Draft = {
	table: Table;
	key: readonly string[];
	joins: Join[];
	schema?: string;
	shared?: readonly string[];
};
/** A draft's table as a person can tell it from another of its name. */
const calledOf = (d: Draft) =>
	d.schema === undefined ? d.table.name : `${d.schema}.${d.table.name}`;
/** Which table a source reads where schemas share its name, for a person to confirm. */
const schemaNote = (d: Draft): string[] =>
	d.schema === undefined || d.shared === undefined
		? []
		: [
				`${d.table.name} is in more than one schema (${d.shared.join(", ")}). The source reads ${d.schema}.${d.table.name}. Confirm, or change its schema.`,
			];

/** The measures and dimensions of a table's own columns: not its key, its tenant columns or its join columns. */
function members(d: Draft, skip: ReadonlySet<string>, notes: string[]) {
	const measures: Record<string, MeasureDef> = {
		count: { kind: "count", merge: "sum", label: memberLabel(camel(d.table.name)) },
	};
	const dimensions: Record<string, DimensionDef> = {};
	for (const column of d.table.columns.filter((c) => !skip.has(c.name) && IDENT.test(c.name))) {
		const measure = measureOf(column);
		const dim = measure === undefined ? dimensionOf(column, notes, d.table.name) : undefined;
		if (measure !== undefined) measures[camel(column.name.replace(/_cents$/u, ""))] = measure;
		if (dim !== undefined) dimensions[camel(column.name)] = dim;
	}
	return { measures, dimensions };
}

function timeOf(dimensions: Record<string, DimensionDef>): string | undefined {
	const times = Object.entries(dimensions)
		.filter(([, d]) => d.kind === "time")
		.map(([n]) => n);
	return times.find((n) => n === "createdAt") ?? times[0];
}

/** How each table is tied to a tenant: its own columns, or through a required join to a table that is. */
function tenancy(drafts: ReadonlyMap<string, Draft>, tenant: Record<string, string>) {
	const tied = new Map<string, SourceDef["tenant"]>();
	for (const [name, d] of drafts)
		if (Object.values(tenant).every((c) => d.table.columns.some((col) => col.name === c)))
			tied.set(name, { columns: tenant });
	for (let changed = true; changed; ) {
		changed = false;
		for (const [name, d] of drafts) {
			const parent = tied.has(name)
				? undefined
				: (d.joins.find((j) => j.required && tied.has(j.to)) ??
					d.joins.find((j) => tied.has(j.to)));
			if (parent !== undefined) {
				tied.set(name, { via: parent.name });
				changed = true;
			}
		}
	}
	return tied;
}

export const ONE_TENANT_NOTE =
	"No --tenant given: an app of one tenant, where every viewer reads every row of every table. For many tenants, pass --tenant key=column (for example --tenant org=org_id).";

/** A source's tenant and policy; neither in a model of one tenant, where every viewer reads every row. */
function access(d: Draft, binding: SourceDef["tenant"], notes: string[]) {
	if (binding === undefined) return {};
	if ("via" in binding) return { tenant: binding, policy: { via: binding.via } };
	notes.push(
		`${d.table.name}: every viewer in the tenant reads every row. Confirm, or give it a policy.`,
	);
	return { tenant: binding, policy: "all" as const };
}

function sourceOf(
	d: Draft,
	binding: SourceDef["tenant"],
	tenant: Record<string, string>,
	notes: string[],
): SourceDef {
	const skip = new Set([
		...d.key,
		...Object.values(tenant),
		...d.joins.flatMap((j) => j.on.map(([l]) => l)),
	]);
	notes.push(...schemaNote(d));
	const { measures, dimensions } = members(d, skip, notes);
	const time = timeOf(dimensions);
	return {
		table: d.table.name,
		...(d.schema === undefined ? {} : { schema: d.schema }),
		in: "main",
		key: d.key,
		...(d.table.kind === "table" ? {} : { unproven: true }),
		...(time === undefined ? {} : { time }),
		...access(d, binding, notes),
		...(d.joins.length === 0
			? {}
			: {
					joins: Object.fromEntries(
						d.joins.map((j) => [
							j.name,
							{ to: j.to, on: j.on, relationship: j.unique ? "one_to_one" : "many_to_one" },
						]),
					),
				}),
		measures,
		dimensions,
	};
}

/** The schemas of each name more than one schema holds: such a name does not say which table. */
function sharedNames(tables: readonly Table[]): ReadonlyMap<string, readonly string[]> {
	const schemas = new Map<string, string[]>();
	for (const { name, schema } of tables)
		if (schema !== undefined) schemas.set(name, [...(schemas.get(name) ?? []), schema]);
	return new Map([...schemas].filter(([, held]) => held.length > 1));
}

/**
 * A draft per source: the keyed tables, by name. A source is named by its table alone, so where
 * schemas share a name it reads the last keyed table of that name and says that table's schema.
 * The note that names the choice is written with the source, so a draft that becomes no source
 * is not said to be read. A join points only at a table a source reads.
 */
function draftsOf(candidates: readonly Table[]) {
	const notes: string[] = [];
	const shared = sharedNames(candidates);
	const keyed = new Map<string, { table: Table; key: readonly string[] }>();
	for (const table of candidates) {
		const key = keyOf(table);
		const called =
			shared.has(table.name) && table.schema !== undefined
				? `${table.schema}.${table.name}`
				: table.name;
		if (key === undefined)
			notes.push(`${called} has no unique key, so it is left out. Add a primary key to read it.`);
		else keyed.set(table.name, { table, key });
	}
	const read = new Map([...keyed].map(([name, { table }]) => [name, table]));
	const drafts = new Map<string, Draft>();
	for (const [name, { table, key }] of keyed) {
		const held = shared.get(name);
		const joins = joinsOf(table, read);
		drafts.set(name, {
			table,
			key,
			joins,
			...(held === undefined || table.schema === undefined
				? {}
				: { schema: table.schema, shared: held }),
		});
	}
	return { drafts, notes };
}

/**
 * A first model from what the database says: a source per keyed table, tied to the tenant (when
 * given) by its own columns or a required foreign key; joins from foreign keys; a count, sums of
 * exact and float columns, dimensions of the rest. What it leaves out, every source open to the
 * whole tenant, and every source whose name more than one schema holds, is named for a person
 * to confirm.
 */
export function proposeModel(schema: DbSchema, tenant: Record<string, string>): Proposal {
	const candidates = schema.tables.filter(
		(t) =>
			(schema.defaultSchema === undefined || t.schema === schema.defaultSchema) &&
			!t.name.startsWith("dd_") &&
			IDENT.test(t.name),
	);
	const { drafts, notes } = draftsOf(candidates);
	const keys = Object.keys(tenant);
	if (keys.length === 0) {
		const sources = Object.fromEntries(
			[...drafts].map(([n, d]) => [n, sourceOf(d, undefined, {}, notes)]),
		);
		return { model: { version: 1, sources }, notes: [...notes, ONE_TENANT_NOTE] };
	}
	const tied = tenancy(drafts, tenant);
	const sources: Record<string, SourceDef> = {};
	for (const [name, d] of drafts) {
		const binding = tied.get(name);
		if (binding === undefined)
			notes.push(
				`${calledOf(d)} has no ${Object.values(tenant).join(", ")} and no foreign key to a table that does, so it is left out.`,
			);
		else
			sources[name] = sourceOf(
				{ ...d, joins: d.joins.filter((j) => drafts.has(j.to) && tied.has(j.to)) },
				binding,
				tenant,
				notes,
			);
	}
	return { model: { version: 1, tenant: { keys }, sources }, notes };
}
