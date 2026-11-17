import type { DbSchema } from "@derive-to/dashboards-core";
import { proposeModel } from "./propose";

type Table = DbSchema["tables"][number];

/** A way the app could be split into tenants: the table each tenant is a row of, and the column other tables name it by. */
export type TenantCandidate = {
	/** The tenant key the model would declare, from the table's name: `Organization` is `organization`. */
	key: string;
	/** The column that holds a tenant's id in the tables tied by their own columns. */
	column: string;
	/** The table a tenant is a row of; with no such table, the column's own stem (`org` for `org_id`). */
	table: string;
	/** False when no table holds the tenants: the column alone names them, in every table that has it. */
	hasTable: boolean;
	/** Tables `init` would tie to the tenant (by the column, or through a required join), of all keyed tables. */
	ties: number;
	of: number;
	/** Its name reads as a tenant (organization, team, workspace, account, tenant, company). */
	named: boolean;
};

/** Who a row belongs to: a person table, and each table's columns that point at it. */
export type OwnerCandidate = { table: string; columns: { table: string; column: string }[] };

export type Detected = {
	tenants: TenantCandidate[];
	/** The candidate `init --tenant auto` takes, or why none is taken. */
	pick: { candidate: TenantCandidate } | { none: string };
	owners: OwnerCandidate[];
};

// Names are a tie-breaker, never the signal: a candidate must first tie tables together through
// real columns. A person table is never a tenant: people belong to more than one.
const TENANT_NAMES =
	/^(org|orgs|organi[sz]ations?|teams?|workspaces?|accounts?|tenants?|compan(y|ies))$/iu;
const PERSON_NAMES = /^(users?|members?|people|persons?|profiles?|accounts?_users?)$/iu;

const singular = (name: string) =>
	name.endsWith("ies")
		? `${name.slice(0, -3)}y`
		: name.endsWith("s") && !name.endsWith("ss")
			? name.slice(0, -1)
			: name;
const keyOf = (table: string) => {
	const one = singular(table).replaceAll(/[_-]([a-z0-9])/giu, (_m, c: string) => c.toUpperCase());
	return one.charAt(0).toLowerCase() + one.slice(1);
};
const keyed = (t: Table) => t.keys.some((k) => k.where === undefined);

/** Single-column foreign keys, as [the table pointed at, the column that points]. */
const foreignPointers = (schema: DbSchema): [string, string][] =>
	schema.tables.flatMap((t) =>
		t.foreignKeys.flatMap((fk): [string, string][] => {
			const [only, ...rest] = fk.columns;
			return only === undefined || rest.length > 0 ? [] : [[fk.references.table, only]];
		}),
	);

/** Columns named `<table>_id` or `<table>Id` for another table, foreign key or not. */
function namedPointers(schema: DbSchema): [string, string][] {
	const names = new Map(schema.tables.map((t) => [singular(t.name).toLowerCase(), t.name]));
	return schema.tables.flatMap((t) =>
		t.columns.flatMap((c): [string, string][] => {
			const stem = /^(.+?)(_id|Id)$/u.exec(c.name)?.[1]?.toLowerCase() ?? "";
			const target = names.get(stem);
			return target === undefined || target === t.name ? [] : [[target, c.name]];
		}),
	);
}

/** Each table other tables point at, with every column they point at it by. */
function pointers(schema: DbSchema): Map<string, Set<string>> {
	const found = new Map<string, Set<string>>();
	for (const [table, column] of [...foreignPointers(schema), ...namedPointers(schema)])
		found.set(table, new Set([...(found.get(table) ?? []), column]));
	return found;
}

/**
 * The ways the database could be split into tenants, best first: for each table other tables
 * point at, each column they point at it by, how many tables `init` would then tie to it. A
 * person table is listed as an owner instead.
 */
export function detect(schema: DbSchema): Detected {
	const of = schema.tables.filter((t) => !t.name.startsWith("dd_") && keyed(t)).length;
	const people = [...pointers(schema)].filter(([table]) => PERSON_NAMES.test(table));
	const owners = people.map(([table, columns]) => ({
		table,
		columns: schema.tables.flatMap((t) =>
			t.columns.filter((c) => columns.has(c.name)).map((c) => ({ table: t.name, column: c.name })),
		),
	}));
	const tenants = groups(schema)
		.filter((g) => !PERSON_NAMES.test(g.table))
		.flatMap((g) =>
			[...g.columns].map((column) => {
				const key = keyOf(g.table);
				const ties = Object.keys(proposeModel(schema, { [key]: column }).model.sources).length;
				return {
					key,
					column,
					table: g.table,
					hasTable: g.hasTable,
					ties,
					of,
					named: TENANT_NAMES.test(g.table),
				};
			}),
		)
		.filter((t) => t.ties >= 2)
		.toSorted(
			(a, b) =>
				Number(b.named) - Number(a.named) || b.ties - a.ties || a.table.localeCompare(b.table),
		);
	return { tenants, pick: pickOf(tenants), owners };
}

/**
 * What tenants could be: each table others point at, and each `<stem>_id` column that two or
 * more tables share with no table of that name (an `org_id` everywhere and no `org` table).
 */
function groups(schema: DbSchema): { table: string; columns: Set<string>; hasTable: boolean }[] {
	const pointed = pointers(schema);
	const tables = new Set(schema.tables.map((t) => singular(t.name).toLowerCase()));
	const shared = new Map<string, Set<string>>();
	for (const t of schema.tables)
		for (const c of t.columns) {
			const stem = /^(.+?)(_id|Id)$/u.exec(c.name)?.[1];
			if (stem === undefined || tables.has(stem.toLowerCase())) continue;
			shared.set(stem, new Set([...(shared.get(stem) ?? []), `${t.name}\u0000${c.name}`]));
		}
	const orphans = [...shared]
		.filter(([, uses]) => uses.size >= 2)
		.map(([stem, uses]) => ({
			table: stem,
			columns: new Set([...uses].map((u) => u.split("\u0000")[1] ?? "")),
			hasTable: false,
		}));
	return [
		...[...pointed].map(([table, columns]) => ({ table, columns, hasTable: true })),
		...orphans,
	];
}

/**
 * The candidate taken without asking: the one tenant-named table that ties the most tables,
 * when no other tenant-named one ties as many. Anything less clear is left to a person.
 */
function pickOf(tenants: readonly TenantCandidate[]): Detected["pick"] {
	const named = tenants.filter((t) => t.named);
	const [first, second] = named;
	if (first === undefined)
		return {
			none:
				tenants.length === 0
					? "No table is pointed at by enough others to be a tenant: this looks like an app of one tenant."
					: "No table is named like a tenant (organization, team, workspace, account, tenant, company).",
		};
	if (second !== undefined && second.ties >= first.ties)
		return {
			none: `${first.table}.${first.column} and ${second.table}.${second.column} tie as many tables; say which one with --tenant.`,
		};
	return { candidate: first };
}

/** One line per candidate, as `scan` and `init --tenant auto` print it. */
export const describeTenant = (t: TenantCandidate) =>
	`--tenant ${t.key}=${t.column}  (${t.hasTable ? t.table : `no ${t.table} table, ${t.column} alone`}; ties ${String(t.ties)} of ${String(t.of)} tables)`;
