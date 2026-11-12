import type { BoundFilter, Cell, LockEntry, Principal, WireQuery } from "../src/index";

/**
 * The conformance set: queries over `DERIVE_ROWS` with answers computed by hand, not by
 * the oracle. Every engine must give exactly these answers, and so must the oracle. Each
 * answer's derivation is in its comment.
 */
export type ConformanceCase = {
	name: string;
	query: WireQuery;
	principal?: Principal;
	locks?: readonly LockEntry<BoundFilter>[];
	expect: { rows: Cell[][]; other?: Cell[][]; totals?: Cell[][] } | { error: string };
};

const tenant = { org: "o1" };
export const OWNER: Principal = { channel: "user", viewer: { id: "u1", tenant, roles: ["owner"] } };
const MEMBER: Principal = { channel: "user", viewer: { id: "u2", tenant, roles: [] } };
const LINK: Principal = { channel: "public_link", tenant, linkId: "l1" };
const OTHER_ORG: Principal = {
	channel: "user",
	viewer: { id: "u9", tenant: { org: "o2" }, roles: ["owner"] },
};
const NO_TENANT: Principal = {
	channel: "user",
	viewer: { id: "u1", tenant: {}, roles: ["owner"] },
};

const int = (n: number): Cell => ({ t: "int", v: String(n) });
const dec = (v: string): Cell => ({ t: "decimal", v });
const q = (source: string, measures: string[], more: Partial<WireQuery> = {}): WireQuery => ({
	kind: "aggregate",
	source,
	measures: measures.map((measure, i) => ({ as: `m${i + 1}`, measure })),
	...more,
});
const by = (...members: string[]) => ({
	dimensions: members.map((member, i) => ({ as: `d${i + 1}` as const, member })),
});
const days = {
	time: {
		dimension: "job.createdAt",
		grain: "day" as const,
		range: { from: "2026-11-01T00:00:00Z", to: "2026-11-04T00:00:00Z" },
	},
};

export const CASES: readonly ConformanceCase[] = [
	// a1, a2. a3 is invite-only, a4 removed, a5 in o2.
	{
		name: "artifacts an owner sees",
		query: q("artifact", ["artifact.count"]),
		expect: { rows: [[int(2)]] },
	},
	{
		name: "grouped, keys in order",
		query: q("artifact", ["artifact.count"], by("artifact.kind")),
		expect: {
			rows: [
				["deck", int(1)],
				["page", int(1)],
			],
		},
	},
	{
		name: "ordered by a dimension, descending",
		query: q("artifact", ["artifact.count"], {
			...by("artifact.kind"),
			order: [{ by: "d1", dir: "desc" }],
		}),
		expect: {
			rows: [
				["page", int(1)],
				["deck", int(1)],
			],
		},
	},
	// v1 web, v2 mcp, v3 mcp. v4 is on invite-only a3, v5 in o2.
	{
		name: "versions follow their artifact's policy",
		query: q("version", ["version.count"], by("version.source")),
		expect: {
			rows: [
				["mcp", int(2)],
				["web", int(1)],
			],
		},
	},
	{
		name: "distinct artifacts published",
		query: q("version", ["version.artifacts"]),
		expect: { rows: [[int(2)]] },
	},
	// c1, c2, c3 visible; c4 is on a3. Open threads among them: t1.
	{
		name: "comments and open threads",
		query: q("comment", ["comment.count", "comment.openThreads"]),
		expect: { rows: [[int(3), int(1)]] },
	},
	// w1, w2, w3 visible; viewers x and y.
	{
		name: "views and distinct viewers",
		query: q("view", ["view.count", "view.viewers"]),
		expect: { rows: [[int(3), int(2)]] },
	},
	{
		name: "confirmed reads",
		query: q("view_read", ["view_read.count"]),
		expect: { rows: [[int(1)]] },
	},
	// j1, j2, j4, j6. j3 is another person's job with the built-in agent; j5 is in o2.
	{ name: "jobs an owner sees", query: q("job", ["job.count"]), expect: { rows: [[int(4)]] } },
	// 1,500,000 + 250,000 + null + 100 micro-dollars.
	{ name: "spend is exact", query: q("job", ["job.spend"]), expect: { rows: [[dec("1.750100")]] } },
	// j6's agent no longer exists: the null group, last.
	{
		name: "joined label, missing target is null",
		query: q("job", ["job.count"], by("job.agent.name")),
		expect: {
			rows: [
				["Builder", int(2)],
				["Derive", int(1)],
				[null, int(1)],
			],
		},
	},
	// Durations 30 s and 60 s; j4 and j6 have no duration.
	{
		name: "median duration",
		query: q("job", ["job.durationP50"]),
		expect: { rows: [[45_000_000]] },
	},
	// done: j1, j2, j6. failed: j4.
	{
		name: "top 1 with Other and totals",
		query: q("job", ["job.count"], { ...by("job.status"), limit: 1, other: true, total: true }),
		expect: { rows: [["done", int(3)]], other: [[int(1)]], totals: [[int(4)]] },
	},
	{
		name: "by day",
		query: q("job", ["job.count"], days),
		expect: {
			rows: [
				["2026-11-01", int(1)],
				["2026-11-02", int(1)],
				["2026-11-03", int(2)],
			],
		},
	},
	{
		name: "a range excludes its end",
		query: q("job", ["job.count"], {
			time: {
				dimension: "job.createdAt",
				range: { from: "2026-11-02T00:00:00Z", to: "2026-11-03T00:00:00Z" },
			},
		}),
		expect: { rows: [[int(1)]] },
	},
	// failed 1 of 4, to 6 places.
	{
		name: "a calc is exact and rounded once",
		query: {
			...q("job", ["job.count", "job.count"]),
			measures: [
				{ as: "m1", measure: "job.count" },
				{
					as: "m2",
					measure: "job.count",
					filter: { member: "job.status", op: "equals", values: ["failed"] },
				},
			],
			calc: [{ as: "c1", formula: { op: "/", args: [{ ref: "m2" }, { ref: "m1" }] } }],
		},
		expect: { rows: [[int(4), int(1), dec("0.250000")]] },
	},
	// The lock reaches the fact through job.agent: j1 and j4. j6 has no agent, so it is out.
	{
		name: "a lock on a joined source restricts facts",
		query: q("job", ["job.count"], by("job.agent.name")),
		locks: [{ on: "agent", filter: { member: "agent.name", op: "equals", values: ["Builder"] } }],
		expect: { rows: [["Builder", int(2)]] },
	},
	{
		name: "a lock that cannot apply refuses",
		query: q("job", ["job.count"]),
		locks: [{ on: "artifact", filter: { member: "artifact.kind", op: "set", values: [] } }],
		expect: { error: "LOCK_NOT_APPLICABLE" },
	},
	{
		name: "a public link matches no user rule",
		query: q("artifact", ["artifact.count"]),
		principal: LINK,
		expect: { rows: [[int(0)]] },
	},
	{
		name: "a member with no role sees no jobs",
		query: q("job", ["job.count"]),
		principal: MEMBER,
		expect: { rows: [[int(0)]] },
	},
	{
		name: "another workspace sees only its own",
		query: q("job", ["job.count", "job.spend"]),
		principal: OTHER_ORG,
		expect: { rows: [[int(1), dec("0.000999")]] },
	},
	{
		name: "a missing tenant value refuses",
		query: q("job", ["job.count"]),
		principal: NO_TENANT,
		expect: { error: "TENANT_MISSING" },
	},
	// Agent names are case-insensitive: "builder" matches "Builder" (j1, j4).
	{
		name: "a case-insensitive filter folds",
		query: q("job", ["job.count"], {
			filters: { member: "job.agent.name", op: "equals", values: ["builder"] },
		}),
		expect: { rows: [[int(2)]] },
	},
];
