import type { Model } from "../model/types";
import type { LockEntry } from "../query/compose";
import type { BoundFilter } from "../query/filter";
import type { Calendar, WireQuery } from "../query/types";
import type { Principal } from "../types/viewer";
import { DRILL_MODEL, DRILL_QUERIES } from "./drill-cases";
import { QUERIES } from "./queries";

/** One case the kit runs: a query asked by a principal, under locks, in a calendar. */
export type KitCase = {
	name: string;
	query: WireQuery;
	principal: Principal;
	locks: readonly LockEntry<BoundFilter>[];
	calendar: Calendar;
	/** The model the case reads: the dataset's when absent, the drill's widened one for a drill. */
	model?: Model;
};

const viewer = (id: string, org: string, roles: string[]): Principal => ({
	channel: "user",
	viewer: { id, tenant: { org }, roles },
});

/**
 * Who asks. Owners of o1 see different jobs (a policy on who asked); a member of o1 has no
 * rule and reads nothing; a public link has no rule either; an owner of o2 sees only o2.
 */
const PRINCIPALS: Readonly<Record<string, Principal>> = {
	"an owner of o1 (u1)": viewer("u1", "o1", ["owner"]),
	"another owner of o1 (u2)": viewer("u2", "o1", ["owner"]),
	"a member of o1 with no rule": viewer("u3", "o1", []),
	"a public link to o1": { channel: "public_link", tenant: { org: "o1" }, linkId: "l1" },
	"an owner of o2": viewer("u9", "o2", ["owner"]),
};

type Locks = readonly LockEntry<BoundFilter>[];

/** The dashboard's locks: none, one on the fact, one on a source the fact reaches. */
function locksFor(source: string): Readonly<Record<string, Locks>> {
	if (source === "job")
		return {
			"": [],
			", locked to jobs not failed": [
				{ on: "job", filter: { member: "job.status", op: "notEquals", values: ["failed"] } },
			],
			", locked to the agent Builder": [
				{ on: "agent", filter: { member: "agent.name", op: "equals", values: ["Builder"] } },
			],
		};
	if (source === "agent" || source === "artifact") return { "": [] };
	return {
		"": [],
		", locked to page artifacts": [
			{ on: "artifact", filter: { member: "artifact.kind", op: "equals", values: ["page"] } },
		],
	};
}

const CALENDARS: Readonly<Record<string, Calendar>> = {
	"": { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	", in New York": { timezone: "America/New_York", weekStart: 0, fiscalYearStartMonth: 4 },
};

/** Each query, by every principal, under each lock that applies, in each calendar given. */
function casesOf(
	queries: Readonly<Record<string, WireQuery>>,
	calendars: Readonly<Record<string, Calendar>>,
): KitCase[] {
	return Object.entries(queries).flatMap(([queryName, query]) =>
		Object.entries(PRINCIPALS).flatMap(([who, principal]) =>
			Object.entries(locksFor(query.source)).flatMap(([lockName, locks]) =>
				Object.entries(calendars).map(([zone, calendar]) => ({
					name: `${queryName}, asked by ${who}${lockName}${zone}`,
					query,
					principal,
					locks,
					calendar,
				})),
			),
		),
	);
}

/** Every query, by every principal, under each lock that applies, in each calendar. */
export function kitCases(): KitCase[] {
	return casesOf(QUERIES, CALENDARS);
}

/** Every read a drill sends, by every principal, under each lock that applies, in UTC. */
export function drillKitCases(): KitCase[] {
	const utc = { "": { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } } as const;
	return casesOf(DRILL_QUERIES, utc).map((c) => ({ ...c, model: DRILL_MODEL }));
}
