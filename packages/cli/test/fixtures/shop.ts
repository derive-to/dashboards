import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgresConnection } from "derive-dashboards";

/** The tables the dbt and Cube fixtures describe, in the `analytics` schema dbt builds into. */
const SCHEMA = `
CREATE SCHEMA analytics;
CREATE TABLE analytics.customers (
	customer_id text PRIMARY KEY,
	org_id text NOT NULL,
	region text,
	signed_up_at timestamptz NOT NULL,
	lifetime_value numeric(12, 2),
	deleted_at timestamptz
);
CREATE TABLE analytics.orders (
	order_id text PRIMARY KEY,
	org_id text NOT NULL,
	customer_id text NOT NULL REFERENCES analytics.customers (customer_id),
	status text NOT NULL,
	ordered_at date NOT NULL,
	is_first_order boolean,
	amount numeric(12, 2) NOT NULL
);
CREATE TABLE analytics.order_items (
	item_id text PRIMARY KEY,
	order_id text NOT NULL REFERENCES analytics.orders (order_id),
	product text NOT NULL,
	quantity integer NOT NULL,
	unit_price float8 NOT NULL
);`;

export const fixture = (path: string) => join(import.meta.dirname, path);

/** A PGlite database with the shop's tables, and a connection to it. */
export async function shop() {
	const db = new PGlite();
	await db.exec(SCHEMA);
	const connection = postgresConnection({
		run: async (text, params) =>
			(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
	});
	return { db, connection };
}

export function output() {
	const out: string[] = [];
	const err: string[] = [];
	return {
		io: { cwd: "", out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
		out,
		err,
	};
}
