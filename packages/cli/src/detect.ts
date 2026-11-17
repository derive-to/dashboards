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
const stemOf = (column: string) => /^(.+?)(_id|Id)$/u.exec(column)?.[1];

/** A column of the table's own primary key: a link there makes a one-to-one extension, never a tenant column. */
const inPrimaryKey = (t: Table, column: string) =>
	t.keys.some((k) => k.primary && k.columns.includes(column));

/**
 * A sign-in library's own table (an OAuth `Account`, a `Session`, a verification token): named
 * like a tenant sometimes, never one. Told by its columns, so a renamed one is caught too.
 */
export function isAuthTable(t: Table): boolean {
	const has = (...names: string[]) => names.some((n) => t.columns.some((c) => c.name === n));
	const oauth =
		has("provider", "providerId", "provider_id") &&
		has("providerAccountId", "provider_account_id", "accountId", "account_id");
	return oauth || /^(sessions?|verification(_?tokens?)?)$/iu.test(t.name);
}

/** At least this share of the tables must tie to a tenant before `--tenant auto` takes it unasked. */
const AUTO_SHARE = 0.4;

/** Single-column foreign keys, as [the table pointed at, the column that points]. */
const foreignPointers = (schema: DbSchema): [string, string][] =>
	schema.tables.flatMap((t) =>
		t.foreignKeys.flatMap((fk): [string, string][] => {
			const [only, ...rest] = fk.columns;
			return only === undefined || rest.length > 0 || inPrimaryKey(t, only)
				? []
				: [[fk.references.table, only]];
		}),
	);

/** Columns named `<table>_id` or `<table>Id` for another table, foreign key or not. */
function namedPointers(schema: DbSchema): [string, string][] {
	const names = new Map(schema.tables.map((t) => [singular(t.name).toLowerCase(), t.name]));
	return schema.tables.flatMap((t) =>
		t.columns.flatMap((c): [string, string][] => {
			const target = names.get(stemOf(c.name)?.toLowerCase() ?? "");
			return target === undefined || target === t.name || inPrimaryKey(t, c.name)
				? []
				: [[target, c.name]];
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
	const auth = new Set(schema.tables.filter((t) => isAuthTable(t)).map((t) => t.name));
	const tenants = groups(schema)
		.filter((g) => !PERSON_NAMES.test(g.table) && !auth.has(g.table))
		.flatMap((g) =>
			[...g.columns].map((column) => {
				// `organizationId` pointing at `Team` names the tenant by the column: organization.
				const stem = stemOf(column) ?? "";
				const key = TENANT_NAMES.test(stem) ? keyOf(stem) : keyOf(g.table);
				const ties = Object.keys(proposeModel(schema, { [key]: column }).model.sources).length;
				return {
					key,
					column,
					table: g.table,
					hasTable: g.hasTable,
					ties,
					of,
					named: TENANT_NAMES.test(g.table) || TENANT_NAMES.test(stem),
				};
			}),
		)
		.filter((t) => t.ties >= 2)
		.toSorted(
			(a, b) =>
				Number(b.named) - Number(a.named) ||
				b.ties - a.ties ||
				// A table itself named like a tenant (Team) reads better than one a column names.
				Number(TENANT_NAMES.test(b.table)) - Number(TENANT_NAMES.test(a.table)) ||
				a.table.localeCompare(b.table),
		)
		// One column pointing at two tables ties the same rows either way: keep its best reading.
		.filter((t, i, all) => all.findIndex((o) => o.key === t.key && o.column === t.column) === i);
	return { tenants, pick: pickOf(tenants), owners };
}

/**
 * What tenants could be: each table others point at, and each `<stem>_id` column that two or
 * more tables share with no table of that name (an `org_id` everywhere and no `org` table).
 */
function groups(schema: DbSchema): { table: string; columns: Set<string>; hasTable: boolean }[] {
	const pointed = pointers(schema);
	const tables = new Set(schema.tables.map((t) => singular(t.name).toLowerCase()));
	const linked = new Set(foreignPointers(schema).map(([, column]) => column));
	const shared = new Map<string, Set<string>>();
	for (const t of schema.tables)
		for (const c of t.columns) {
			// Only a tenant-named id with no table and no foreign key: an `org_id` everywhere. Other
			// shared ids (a Stripe customer, a vector store) name things outside the app.
			const stem = stemOf(c.name);
			if (
				stem === undefined ||
				!TENANT_NAMES.test(stem) ||
				tables.has(stem.toLowerCase()) ||
				linked.has(c.name)
			)
				continue;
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
	if (first.ties < first.of * AUTO_SHARE)
		return {
			none: `${first.table}.${first.column} is named like a tenant but ties only ${String(first.ties)} of ${String(first.of)} tables; say which tenant with --tenant.`,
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
