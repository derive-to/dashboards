import * as fc from "fast-check";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import type { OracleInput } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { viaLocks, viaQuery } from "./custom-queries";
import { AGENTS, query as ciQuery, EXAMPLES, tasks } from "./engine-ci-domain";
import { ciModel } from "./engine-ci-model";
import { calendar, locks, principal, query } from "./engine-queries";

const NOW = new Date(Date.UTC(2026, 10, 11));
const UTC = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const OWNER_O1 = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };

/**
 * The Derive fixture with a child of each kind on the removed artifact a4: the parent passes
 * the children's tenant and policy, but its where hides it, so a member read through the join
 * to it is no value.
 */
const VIA_ROWS = {
	...DERIVE_ROWS,
	version: [
		...(DERIVE_ROWS.version ?? []),
		{ id: "v6", artifact_id: "a4", source: "web", created_at: "2026-11-03T11:00:00Z" },
	],
	comment: [
		...(DERIVE_ROWS.comment ?? []),
		{
			id: "c5",
			artifact_id: "a4",
			thread_id: "t4",
			state: "open",
			created_at: "2026-11-03T11:00:00Z",
		},
	],
	view: [
		...(DERIVE_ROWS.view ?? []),
		{
			id: "w5",
			artifact_id: "a4",
			viewer: "x",
			viewer_kind: "user",
			created_at: "2026-11-03T11:00:00Z",
		},
	],
};

/** The inputs each law about a custom source draws, by what they exercise. */
export const DOMAINS: Record<string, fc.Arbitrary<OracleInput>> = {
	"every query feature, principal, lock and calendar on the Derive fixture": fc
		.tuple(query, principal, locks, calendar)
		.map(([q, p, l, c]) => ({
			model: deriveModel,
			data: DERIVE_ROWS,
			query: q,
			principal: p,
			locks: l,
			now: NOW,
			calendar: c,
		})),
	"tenant and policy through a parent, measure filters and parent locks": fc
		.tuple(viaQuery, principal, viaLocks, calendar)
		.map(([q, p, l, c]) => ({
			model: deriveModel,
			data: VIA_ROWS,
			query: q,
			principal: p,
			locks: l,
			now: NOW,
			calendar: c,
		})),
	"generated rows whose text differs by case, cut with Other and totalled": fc
		.tuple(tasks, ciQuery)
		.map(([rows, q]) => ({
			model: ciModel,
			data: { task: rows.map((r, i) => ({ id: `t${i}`, ...r })), agent: AGENTS },
			query: q,
			principal: OWNER_O1,
			now: NOW,
			calendar: UTC,
		})),
};

/** The ci domain's hand-picked examples, as inputs. */
export const CI_EXAMPLES: OracleInput[] = EXAMPLES.map(([rows, q]) => ({
	model: ciModel,
	data: { task: rows.map((r, i) => ({ id: `t${i}`, ...r })), agent: AGENTS },
	query: q,
	principal: OWNER_O1,
	now: NOW,
	calendar: UTC,
}));
