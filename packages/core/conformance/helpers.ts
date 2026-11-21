import type {
	BoundFilter,
	Calendar,
	Cell,
	LockEntry,
	Model,
	Principal,
	Unread,
	WireQuery,
} from "../src/index";
import type { DataRow } from "../src/oracle/index";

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
	/** The request's calendar; UTC with Monday weeks when absent. */
	calendar?: Calendar;
	/** The request's now, as text time; 2026-11-11T00:00:00Z when absent. */
	now?: string;
	/** Another fixture than Derive's model and rows. */
	fixture?: { model: Model; data: Readonly<Record<string, readonly DataRow[]>> };
	expect:
		| {
				rows: Cell[][];
				other?: Cell[][];
				totals?: Cell[][];
				segmentOther?: Cell[][];
				compare?: {
					rows: Cell[][];
					totals?: Cell[][];
					segmentOther?: Cell[][];
					range: { from: string; to: string };
				};
				unreadable?: true;
				/** Stored values the query read past because they did not read, by column. */
				unread?: readonly Unread[];
		  }
		| { error: string };
};

const tenant = { org: "o1" };
export const OWNER: Principal = { channel: "user", viewer: { id: "u1", tenant, roles: ["owner"] } };
export const MEMBER: Principal = { channel: "user", viewer: { id: "u2", tenant, roles: [] } };
export const LINK: Principal = { channel: "public_link", tenant, linkId: "l1" };
export const OTHER_ORG: Principal = {
	channel: "user",
	viewer: { id: "u9", tenant: { org: "o2" }, roles: ["owner"] },
};
export const NO_TENANT: Principal = {
	channel: "user",
	viewer: { id: "u1", tenant: {}, roles: ["owner"] },
};

export const int = (n: number): Cell => ({ t: "int", v: String(n) });
export const dec = (v: string): Cell => ({ t: "decimal", v });
export const q = (
	source: string,
	measures: string[],
	more: Partial<WireQuery> = {},
): WireQuery => ({
	kind: "aggregate",
	source,
	measures: measures.map((measure, i) => ({ id: `m${i + 1}`, measure })),
	...more,
});
export const by = (...members: string[]) => ({
	dimensions: members.map((member, i) => ({ id: `d${i + 1}` as const, member })),
});
export const days = {
	time: {
		dimension: "job.createdAt",
		grain: "day" as const,
		range: { from: "2026-11-01T00:00:00Z", to: "2026-11-04T00:00:00Z" },
	},
};
