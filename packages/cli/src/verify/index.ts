import type {
	DbSchema,
	IntrospectingConnection,
	Model,
	PolicyRule,
	QueryConnection,
	Sql,
	Viewer,
} from "@derive-to/dashboards-core";
import { deriveDashboards } from "derive-dashboards";
import { type CliConfig, readConnection } from "../config";
import type { Io } from "../io";
import { countOf, sourceOf } from "../starters/model";
import { busiestTenants, handCount, nobodyFor, otherPath, pathOf, readsWholeTenant } from "./paths";

const OPTIONS = () => ({
	signal: new AbortController().signal,
	deadline: Date.now() + 60_000,
	maxRows: 10,
});

/** One number from one SQL statement: a count. */
async function scalar(connection: QueryConnection, sql: Sql): Promise<number> {
	const { value } = await connection.session(OPTIONS(), (s) => s.run(sql));
	return Number(value.rows[0]?.[0] ?? 0);
}

/** The two tenants with the most rows, each as its tenant values. */
export async function tenantsOf(
	model: Model,
	connection: QueryConnection,
): Promise<Record<string, string>[]> {
	const found = busiestTenants(model);
	if (found === undefined) return [];
	const { value } = await connection.session(OPTIONS(), (s) => s.run(found.sql));
	return value.rows.map((row) => Object.fromEntries(found.keys.map((k, i) => [k, String(row[i])])));
}

/** The first cell of an answer's first row, when it has one. */
function firstCell(answer: object): unknown {
	const rows: unknown = "rows" in answer ? answer.rows : undefined;
	if (!Array.isArray(rows)) return undefined;
	const row: unknown = rows.at(0);
	const cells: readonly unknown[] = Array.isArray(row) ? row : [];
	return row === undefined ? null : cells.at(0);
}

/** Every rule of the model's policies, named and inline. */
const rulesOf = (model: Model): PolicyRule[] => [
	...Object.values(model.policies ?? {}).flatMap((p) => p.rules),
	...Object.values(model.sources).flatMap((d) =>
		typeof d.policy === "object" && "rules" in d.policy ? d.policy.rules : [],
	),
];

/**
 * The viewer that reads the most: every role and attribute value the model's policies name. A
 * source must still read no other tenant's rows for it; a viewer with none would read nothing
 * under most policies, and prove nothing.
 */
export function broadestViewer(model: Model): Viewer {
	const rules = rulesOf(model);
	const roles = [...new Set(rules.flatMap((r) => r.when?.roles ?? []))];
	const attributes = Object.fromEntries(
		rules.flatMap((r) =>
			r.when?.attribute === undefined ? [] : [[r.when.attribute.key, r.when.attribute.in]],
		),
	);
	return { id: "derive-dashboards-verify", roles, attributes };
}

/** The count in an answer; 0 for "no access" or no rows, NaN for anything else. */
function numberOf(answer: unknown): number {
	if (typeof answer !== "object" || answer === null) return Number.NaN;
	if ("unreadable" in answer) return 0;
	const cell = firstCell(answer);
	if (cell === null) return 0;
	return typeof cell === "object" && cell !== undefined && "v" in cell
		? Number(cell.v)
		: Number.NaN;
}

type Check = {
	source: string;
	tenant: string;
	library: number;
	hand: number;
	whole: boolean;
	nobody: boolean;
	other?: { by: string; count: number };
	/** What went wrong when the check could not run. */
	error?: string;
};
type Run = {
	model: Model;
	schema: DbSchema;
	connection: QueryConnection;
	ask: (viewer: Viewer, source: string, count: string) => Promise<number>;
};

/** A check that could not run, with the database's or library's reason. */
async function guarded(run: Run, name: string, tenant: Record<string, string>, nobody: boolean) {
	try {
		return await check(run, name, tenant, nobody);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		const failed: Check = {
			source: name,
			tenant: Object.values(tenant).join("/"),
			library: Number.NaN,
			hand: Number.NaN,
			whole: true,
			nobody,
			error: reason,
		};
		return failed;
	}
}

/** One source read as one tenant: the library's count, the hand count, and a second way's count when it has one. */
async function check(
	run: Run,
	name: string,
	tenant: Record<string, string>,
	nobody: boolean,
): Promise<Check | undefined> {
	const { model, connection } = run;
	const path = pathOf(model, name);
	const count = countOf(sourceOf(model, name));
	if (path === undefined || count === undefined) return undefined;
	const viewer: Viewer = { ...broadestViewer(model), tenant };
	const second = otherPath(run.schema, model, name, path);
	const [library, hand, other] = await Promise.all([
		run.ask(viewer, name, count),
		scalar(connection, handCount(model, name, path, tenant)),
		second === undefined ? undefined : scalar(connection, handCount(model, name, second, tenant)),
	]);
	const by =
		second === undefined
			? ""
			: second.joins.length === 0
				? `its own ${Object.values(second.columns).join(", ")}`
				: `its way through ${second.joins.join(".")}`;
	return {
		source: name,
		tenant: Object.values(tenant).join("/"),
		library,
		hand,
		whole: readsWholeTenant(model, name, path),
		nobody,
		...(other === undefined || other === hand ? {} : { other: { by, count: other } }),
	};
}

const passes = (c: Check) =>
	c.error === undefined &&
	Number.isFinite(c.library) &&
	(c.whole ? c.library === c.hand : c.library <= c.hand) &&
	c.other === undefined;

function line(c: Check): string {
	const who = c.nobody ? "a tenant with no rows" : c.tenant;
	if (c.error !== undefined) return `  FAIL  ${c.source} as ${who}: could not run: ${c.error}`;
	const fewer = c.whole ? "" : " (a policy or where: may read fewer, never more)";
	const other =
		c.other === undefined
			? ""
			: `; ${c.other.by} says ${String(c.other.count)}, so the two ways to the tenant disagree`;
	return `  ${passes(c) ? "ok  " : "FAIL"}  ${c.source} as ${who}: library ${String(c.library)}, by hand ${String(c.hand)}${fewer}${other}`;
}

/** The library over the config's connections, asked as any viewer: tenancy is what is checked, not grants. */
function asker(model: Model, config: CliConfig, connection: IntrospectingConnection): Run["ask"] {
	const ids = [...new Set(Object.values(model.sources).map((s) => s.in))];
	const dash = deriveDashboards({
		model,
		secret: `${crypto.randomUUID()}${crypto.randomUUID()}`,
		viewer: () => null,
		access: { can: () => true },
		connections: Object.fromEntries(ids.map((id) => [id, config.connections?.[id] ?? connection])),
	});
	return async (viewer, source, count) => {
		const query = {
			kind: "aggregate" as const,
			source,
			measures: [{ id: "m1" as const, measure: `${source}.${count}` }],
		};
		return numberOf(await dash.api.queryRun({ viewer, body: { query } }));
	};
}

function report(
	checks: readonly Check[],
	skipped: readonly string[],
	tenants: number,
	io: Io,
): number {
	for (const name of skipped)
		io.out(`  ${name}: skipped (shared, no way to the tenant's columns, or no plain count).`);
	for (const c of checks) io.out(line(c));
	const failed = checks.filter((c) => !passes(c)).length;
	io.out(
		failed === 0
			? `Every source read only its own tenant's rows (${String(checks.length)} checks).`
			: `${String(failed)} of ${String(checks.length)} checks failed: a source read rows it should not, or missed its tenant's own.`,
	);
	return failed === 0 && tenants >= 2 ? 0 : 1;
}

/**
 * `verify`: reads the app's own data as two real tenants and one that has no rows, through the
 * library, and compares every source with a count written by hand. A source must never read
 * another tenant's rows; one with no policy of its own must read all of its tenant's. Read-only.
 */
export async function verify(config: CliConfig, io: Io): Promise<number> {
	const { model } = config;
	if (model === undefined)
		throw new Error("The config has no model. `derive-dashboards init` writes one.");
	if (model.tenant === undefined) {
		io.out(
			"The model has one tenant: every viewer reads every row, so there is nothing to keep apart.",
		);
		return 0;
	}
	const connection = readConnection(config);
	if (connection === undefined) throw new Error("The config has no connection to verify against.");
	const [tenants, schema] = await Promise.all([
		tenantsOf(model, connection),
		connection.introspect(),
	]);
	if (tenants.length < 2)
		io.out(
			`Only ${String(tenants.length)} tenant has rows. Add a second one to the development database to prove rows stay apart; checking what there is.`,
		);
	const run: Run = { model, schema, connection, ask: asker(model, config, connection) };
	const nobody = nobodyFor(schema, model);
	const names = Object.keys(model.sources);
	const results = await Promise.all(
		names.flatMap((name) => [
			...tenants.map((tenant) => guarded(run, name, tenant, false)),
			guarded(run, name, nobody, true),
		]),
	);
	const checks = results.filter((c) => c !== undefined);
	const skipped = names.filter((n) => !checks.some((c) => c.source === n));
	return report(checks, skipped, tenants.length, io);
}
