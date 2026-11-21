import type { PGlite } from "@electric-sql/pglite";
import { faker } from "@faker-js/faker";

/** The host's own schema: plain tables, nothing dashboards-specific. */
export const SCHEMA = `
CREATE TABLE person (id text PRIMARY KEY, org_id text NOT NULL, name text NOT NULL, team text NOT NULL);
CREATE TABLE project (id text PRIMARY KEY, org_id text NOT NULL, name text NOT NULL, team text NOT NULL);
CREATE TABLE task (
	id text PRIMARY KEY,
	project_id text NOT NULL REFERENCES project (id),
	assignee_id text REFERENCES person (id),
	status text NOT NULL,
	priority text NOT NULL,
	hours numeric(8, 2),
	created_at timestamptz NOT NULL,
	closed_at timestamptz
);
CREATE TABLE invoice (
	id text PRIMARY KEY,
	org_id text NOT NULL,
	plan text NOT NULL,
	amount_cents bigint NOT NULL,
	issued_on date NOT NULL
);`;

const TEAMS = ["design", "platform", "growth"] as const;
const ORGS = ["acme", "globex"] as const;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** New York's offset from UTC in winter; an hour out in summer does not matter for fake data. */
const NEW_YORK = 5;

type Row = readonly (string | number | null)[];
type Priority = "low" | "medium" | "high" | "urgent";
type Range = readonly [number, number];

const PRIORITIES: readonly { weight: number; value: Priority }[] = [
	{ weight: 3, value: "low" },
	{ weight: 4, value: "medium" },
	{ weight: 2, value: "high" },
	{ weight: 1, value: "urgent" },
];
/** Days a task takes from opened to done: urgent work jumps the queue. */
const CYCLE_DAYS: Record<Priority, Range> = {
	urgent: [0.2, 2],
	high: [0.5, 5],
	medium: [1, 9],
	low: [2, 15],
};
/** Hours logged on a task: bigger, riskier work is marked higher. */
const EFFORT: Record<Priority, Range> = {
	urgent: [1, 12],
	high: [1, 10],
	medium: [0.5, 8],
	low: [0.25, 4],
};
/** When people open tasks, by hour of the working day in New York: mornings and mid-afternoons. */
const WORK_HOURS = [2, 6, 9, 8, 4, 5, 8, 8, 6, 4, 2, 1].map((weight, i) => ({
	weight,
	value: 8 + i,
}));
/** Within a team, the lead and a senior carry more of the work than the newest member. */
const LOAD = [4, 3, 2, 1].map((weight, i) => ({ weight, value: i }));
/** Some projects are busier than others: each team has one main project and one smaller one. */
const PROJECTS = [5, 2, 4, 3, 4, 1].map((weight, i) => ({ weight, value: i }));
/** How long each team's work takes against the usual: design reviews more, growth ships small. */
const PACE = [1.4, 1, 0.75];

async function insert(db: PGlite, table: string, columns: readonly string[], rows: readonly Row[]) {
	const width = columns.length;
	const tuples = rows.map(
		(_r, i) => `(${columns.map((_c, j) => `$${i * width + j + 1}`).join(", ")})`,
	);
	await db.query(
		`INSERT INTO ${table} (${columns.join(", ")}) VALUES ${tuples.join(", ")}`,
		rows.flat(),
	);
}

function people(org: string): Row[] {
	return Array.from({ length: 12 }, (_v, i) => [
		`${org}-u${i}`,
		org,
		`${faker.person.firstName()} ${faker.person.lastName()}`,
		TEAMS[i % 3] ?? "design",
	]);
}

function projects(org: string): Row[] {
	return TEAMS.flatMap((team, t) =>
		[0, 1].map((n) => [`${org}-p${t * 2 + n}`, org, faker.commerce.productName(), team]),
	);
}

const between = ([min, max]: Range) => faker.number.float({ min, max });
const isWeekend = (day: number) => [0, 6].includes(new Date(day).getUTCDay());

/** A day in the last 13 weeks, recent ones busier (the team grew), weekends mostly quiet. */
function workday(now: number): number {
	const today = now - (now % DAY);
	let day: number;
	do day = today - Math.floor(91 * faker.number.float() ** 1.15) * DAY;
	while (isWeekend(day) && faker.datatype.boolean({ probability: 0.85 }));
	return day;
}

/** When a task was opened: a working hour of a working day, never after now. */
function openedAt(now: number): number {
	const hour = faker.helpers.weightedArrayElement(WORK_HOURS) + NEW_YORK;
	const at = workday(now) + hour * HOUR + faker.number.int({ max: HOUR - 1 });
	return at > now ? at - DAY : at;
}

/** Who a task goes to: mostly someone on the project's team, now and then anyone. */
function assignee(org: string, team: number): string {
	const i = faker.datatype.boolean({ probability: 0.8 })
		? team + 3 * faker.helpers.weightedArrayElement(LOAD)
		: faker.number.int({ max: 11 });
	return `${org}-u${i}`;
}

/** Where an unfinished task stands, by how far into its expected time it is. */
function stage(progress: number): string {
	if (progress < 0.25) return "todo";
	return progress < 0.8 ? "doing" : "review";
}

const hoursOf = (priority: Priority) =>
	faker.datatype.boolean({ probability: 0.85 })
		? Number(between(EFFORT[priority]).toFixed(2))
		: null;

function task(org: string, i: number, now: number): Row {
	const project = faker.helpers.weightedArrayElement(PROJECTS);
	const team = Math.floor(project / 2);
	const priority = faker.helpers.weightedArrayElement(PRIORITIES);
	const opened = openedAt(now);
	const cycle = between(CYCLE_DAYS[priority]) * (PACE[team] ?? 1) * DAY;
	// Most work closes when it is due; one task in ten stalls and stays open.
	const done = opened + cycle <= now && faker.datatype.boolean({ probability: 0.9 });
	const status = done ? "done" : stage((now - opened) / cycle);
	const unassigned = faker.datatype.boolean({ probability: status === "todo" ? 0.3 : 0.03 });
	return [
		`${org}-t${i}`,
		`${org}-p${project}`,
		unassigned ? null : assignee(org, team),
		status,
		priority,
		hoursOf(priority),
		new Date(opened).toISOString(),
		done ? new Date(opened + cycle).toISOString() : null,
	];
}

const PLANS = [
	{ weight: 5, value: "starter" },
	{ weight: 3, value: "team" },
	{ weight: 1, value: "business" },
] as const;
const PRICE = { starter: 2_900, team: 9_900, business: 49_900 };

/** A day of the month `back` months before now's, or null when it is still to come. */
function billingDay(now: number, back: number): string | null {
	const today = new Date(now);
	const day = new Date(
		Date.UTC(
			today.getUTCFullYear(),
			today.getUTCMonth() - back,
			faker.number.int({ min: 1, max: 28 }),
		),
	);
	return day.getTime() > now ? null : day.toISOString().slice(0, 10);
}

/** Six months of invoices, more customers each month; this month's only up to today. */
function invoices(org: string, now: number): Row[] {
	return [5, 4, 3, 2, 1, 0].flatMap((back) =>
		Array.from({ length: 60 + 8 * (5 - back) }, (_v, i) => {
			const plan = faker.helpers.weightedArrayElement(PLANS);
			const seats = faker.number.int({ min: 1, max: 4 });
			const issued = billingDay(now, back);
			return issued === null
				? []
				: [[`${org}-i${back}-${i}`, org, plan, PRICE[plan] * seats, issued]];
		}).flat(),
	);
}

/** Creates the host's tables and fills them with the same fake data every time. */
export async function seed(db: PGlite, now: number): Promise<void> {
	faker.seed(42);
	await db.exec(SCHEMA);
	const rows = ORGS.map((org) => ({
		people: people(org),
		projects: projects(org),
		tasks: Array.from({ length: 1500 }, (_v, i) => task(org, i, now)),
		invoices: invoices(org, now),
	}));
	await insert(
		db,
		"person",
		["id", "org_id", "name", "team"],
		rows.flatMap((r) => r.people),
	);
	await insert(
		db,
		"project",
		["id", "org_id", "name", "team"],
		rows.flatMap((r) => r.projects),
	);
	const taskColumns = [
		"id",
		"project_id",
		"assignee_id",
		"status",
		"priority",
		"hours",
		"created_at",
		"closed_at",
	];
	for (const r of rows) await insert(db, "task", taskColumns, r.tasks);
	await insert(
		db,
		"invoice",
		["id", "org_id", "plan", "amount_cents", "issued_on"],
		rows.flatMap((r) => r.invoices),
	);
}
