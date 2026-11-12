import {
	DummyDriver,
	Kysely,
	PostgresAdapter,
	PostgresIntrospector,
	PostgresQueryCompiler,
	type RawBuilder,
	sql,
} from "kysely";
import type { Param, Sql } from "../types/source";

/**
 * SQL is built with Kysely's `sql` template: values become parameters, identifiers are
 * quoted by `ident`, and nothing a user sends is ever spliced into the text. This file is the
 * only one that imports Kysely.
 */
export type Fragment = RawBuilder<unknown>;

export { sql };

/** A quoted identifier, optionally qualified: `ident("t", "col")` is `"t"."col"`. */
export function ident(...names: readonly string[]): Fragment {
	return sql.join(
		names.map((name) => sql.id(name)),
		sql`.`,
	);
}

export function join(parts: readonly Fragment[], separator: Fragment = sql`, `): Fragment {
	return sql.join(parts, separator);
}

/** SQL text written in this package, never from input: keywords, operators, type names. */
export function keyword(text: string): Fragment {
	return sql.raw(text);
}

const POSTGRES = new Kysely<Record<string, never>>({
	dialect: {
		createAdapter: () => new PostgresAdapter(),
		createDriver: () => new DummyDriver(),
		createIntrospector: (db) => new PostgresIntrospector(db),
		createQueryCompiler: () => new PostgresQueryCompiler(),
	},
});

function toParam(value: unknown): Param {
	if (value === null || value instanceof Uint8Array) return value;
	if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
		return value;
	}
	throw new TypeError(`A SQL parameter must be a primitive, got ${typeof value}.`);
}

/** Postgres text with `$1`-style parameters. */
export function compilePostgres(fragment: Fragment): Sql {
	const compiled = fragment.compile(POSTGRES);
	return { text: compiled.sql, params: compiled.parameters.map((value) => toParam(value)) };
}
