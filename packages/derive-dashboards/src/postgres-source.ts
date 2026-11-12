import {
	canonical,
	type IntrospectingSource,
	type PlanNode,
	type ReadSession,
	type RunOptions,
} from "@derive-dashboards/core";
import { postgres } from "@derive-dashboards/core/engine";
import { sha256 } from "./cache";
import { HttpError } from "./http";
import { introspectPostgres } from "./introspect";

/** Runs one statement with its parameters and returns its rows as arrays, in select order. */
export type RunSql = (
	text: string,
	params: readonly unknown[],
) => Promise<readonly (readonly unknown[])[]>;

export type PostgresSourceOptions = {
	/** Defaults to "main". */
	id?: string;
	/** Runs a statement on any connection. */
	run: RunSql;
	/**
	 * Runs `fn` inside one transaction on one connection. With it, every statement of a request
	 * reads one snapshot; without it, each statement reads its own.
	 */
	transaction?: <T>(fn: (run: RunSql) => Promise<T>) => Promise<T>;
};

/** Postgres cancelled the statement: its statement_timeout passed. */
const QUERY_CANCELED = "57014";

function timedOut(error: unknown): boolean {
	return (
		typeof error === "object" && error !== null && "code" in error && error.code === QUERY_CANCELED
	);
}

/** Each statement checks the request is still wanted and inside its deadline before it runs. */
function sessionOf(run: RunSql, options: RunOptions): ReadSession {
	return {
		run: async (sql) => {
			options.signal.throwIfAborted();
			if (Date.now() >= options.deadline)
				throw new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");
			try {
				return { rows: await run(sql.text, sql.params) };
			} catch (error) {
				if (timedOut(error))
					throw new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");
				throw error;
			}
		},
	};
}

/**
 * A Postgres connection for the engine, from two small functions the host writes for its
 * driver. With node-postgres:
 *
 *     postgresSource({
 *       run: async (text, params) => (await pool.query({ text, values: [...params], rowMode: "array" })).rows,
 *     })
 */
export function postgresSource(options: PostgresSourceOptions): IntrospectingSource {
	return {
		id: options.id ?? "main",
		dialect: postgres,
		introspect: () => introspectPostgres(options.run),
		catalogVersion: async () => sha256(canonical(await introspectPostgres(options.run))),
		async explain(statement) {
			const [row] = await options.run(`EXPLAIN (FORMAT JSON) ${statement.text}`, statement.params);
			return planOf(firstPlan(row?.[0]));
		},
		async session(runOptions, fn) {
			const { transaction } = options;
			if (transaction === undefined) {
				return { value: await fn(sessionOf(options.run, runOptions)), consistency: "statement" };
			}
			const value = await transaction(async (run) => {
				await run("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY", []);
				const ms = Math.max(1, Math.ceil(runOptions.deadline - Date.now()));
				await run(`SET LOCAL statement_timeout = ${ms}`, []);
				return fn(sessionOf(run, runOptions));
			});
			return { value, consistency: "snapshot" };
		},
	};
}

type RawPlan = {
	"Node Type"?: string;
	"Relation Name"?: string;
	"Total Cost"?: number;
	"Plan Rows"?: number;
	Plans?: RawPlan[];
};

const isPlan = (value: unknown): value is RawPlan => typeof value === "object" && value !== null;

/** The top plan node of `EXPLAIN (FORMAT JSON)`: driver JSON or its text. */
function firstPlan(raw: unknown): RawPlan {
	const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
	const top: unknown = Array.isArray(parsed) ? parsed[0] : parsed;
	const plan: unknown = isPlan(top) && "Plan" in top ? top.Plan : top;
	return isPlan(plan) ? plan : {};
}

function planOf(raw: RawPlan): PlanNode {
	const relation = raw["Relation Name"] === undefined ? "" : ` on ${raw["Relation Name"]}`;
	return {
		label: `${raw["Node Type"] ?? "Plan"}${relation}`,
		...(raw["Total Cost"] === undefined ? {} : { cost: raw["Total Cost"] }),
		...(raw["Plan Rows"] === undefined ? {} : { rows: raw["Plan Rows"] }),
		children: (raw.Plans ?? []).map((p) => planOf(p)),
	};
}
