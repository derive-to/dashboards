/**
 * The world of the column law (`column-access.laws.test.ts`): a booking app whose staff look
 * across every customer. Two people: `finance` may read a guest's email and what they spent;
 * `success` may not. Each world guards one column (the email, or the spend), in one of two ways
 * (the host's `can` on every read, or `sensitive`), and holds every way the model can read that
 * column: a plain field, a second field on the same column, expressions, a bucket, a field
 * through a join, every kind of measure, and a source with nothing but a distinct count.
 *
 * Each world runs on two databases that differ only in the guarded column's values, renamed one
 * for one (so which rows share a value, and which have none, is the same in both).
 */
import type { Doc, Model, Resource, Verb, Viewer } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import {
	createTables,
	deriveDashboards,
	memoryNotes,
	notes,
	postgresConnection,
} from "../src/index";
import { pgliteAdapter } from "./pglite-adapter";

/** Which column a world guards. */
export type Column = "email" | "spend";
/** How a world guards it: the host's `can` asked on every read, or `sensitive` on one member. */
type Guard = "can" | "sensitive";
/** Which of the two databases: they differ only in the guarded columns' values. */
export type Data = "one" | "two";
export type World = { column: Column; guard: Guard };

export const WORLDS: readonly World[] = (["email", "spend"] as const).flatMap((column) =>
	(["can", "sensitive"] as const).map((guard) => ({ column, guard })),
);

/**
 * The guests' emails, by database. The second is the first renamed one for one: other letters,
 * other lengths and the opposite order, so a list, a length or an order that depends on them
 * differs between the two.
 */
const EMAILS: Record<Data, readonly string[]> = {
	one: ["amy.q1@guests.test", "bo.q2@guests.test", "cy.q3@guests.test", "di.q4@guests.test"],
	two: [
		"zed.w9.long@visitors.test",
		"yan.w8.longer@visitors.test",
		"xi.w7@visitors.test",
		"wu.w6.longest.of.all@visitors.test",
	],
};
/** The leads' emails: a column no field of the model names, only a distinct count. */
const LEADS: Record<Data, readonly string[]> = {
	one: ["lead.k1@prospects.test", "lead.k2@prospects.test", "lead.k3@prospects.test"],
	two: ["cold.j7@elsewhere.test", "cold.j8.more@elsewhere.test", "cold.j9@elsewhere.test"],
};
/** What each guest spent, in cents, by database: other amounts, in other bands, in the opposite order. */
const SPENDS: Record<Data, readonly number[]> = {
	one: [110_011, 220_022, 330_033, 640_064],
	two: [970_097, 860_086, 150_051, 140_041],
};

/** Every value of the guarded column a database holds, in each form an answer could write it. */
export function valuesOf(column: Column, data: Data): string[] {
	if (column === "email") return [...EMAILS[data], ...LEADS[data]];
	// An amount in cents reads as its digits, or as a decimal at two places.
	return [
		...SPENDS[data].flatMap((cents) => [String(cents), (cents / 100).toFixed(2)]),
		...LEADS[data],
	];
}

/** A value the refused viewer guesses: one the first database holds and the second does not. */
export const GUESS: Record<Column, { value: string | number; prefix: string | number }> = {
	email: { value: "amy.q1@guests.test", prefix: "amy" },
	spend: { value: 110_011, prefix: 300_000 },
};

/** Which guest (by place in the lists above, or none) each booking is for. */
const BOOKINGS: readonly (readonly [
	id: string,
	status: string,
	guest: number | null,
	day: number,
])[] = [
	["b01", "confirmed", 0, 1],
	["b02", "confirmed", 0, 2],
	["b03", "cancelled", 1, 2],
	["b04", "confirmed", 2, 3],
	["b05", "pending", null, 3],
	["b06", "confirmed", 3, 4],
	["b07", "cancelled", 1, 5],
	["b08", "pending", 2, 6],
	["b09", "confirmed", null, 7],
	["b10", "confirmed", 3, 8],
];

const text = (value: string | null) => (value === null ? "NULL" : `'${value}'`);

/** The tables, with one database's values in the guarded columns. */
function seed(data: Data): string {
	const bookings = BOOKINGS.map(([id, status, guest, day]) => {
		const email = guest === null ? null : (EMAILS[data][guest] ?? null);
		const spend = guest === null ? "NULL" : String(SPENDS[data][guest] ?? 0);
		return `('${id}', '${status}', ${text(email)}, ${spend}, 500, ${String(day)}, '2026-11-${String(day).padStart(2, "0")}T10:00:00Z')`;
	});
	const payments = BOOKINGS.map(
		([id, , , day], i) =>
			`('p${String(i)}', '${id}', '${i % 2 === 0 ? "card" : "transfer"}', '2026-11-${String(day).padStart(2, "0")}T12:00:00Z')`,
	);
	const leads = [0, 1, 1, 2, null].map(
		(lead, i) =>
			`('l${String(i)}', ${text(lead === null ? null : (LEADS[data][lead] ?? null))}, '${i % 2 === 0 ? "web" : "phone"}', '2026-11-0${String(i + 1)}T09:00:00Z')`,
	);
	return `
		CREATE TABLE booking (id text PRIMARY KEY, status text, guest_email text, spend_cents bigint, fee_cents bigint, nights integer, created_at timestamptz);
		CREATE TABLE payment (id text PRIMARY KEY, booking_id text, method text, created_at timestamptz);
		CREATE TABLE lead (id text PRIMARY KEY, lead_email text, channel text, created_at timestamptz);
		CREATE TABLE guest (email text PRIMARY KEY, tier text);
		INSERT INTO guest VALUES ${EMAILS[data].map((email, i) => `('${email}', '${i % 2 === 0 ? "gold" : "plain"}')`).join(", ")};
		INSERT INTO booking VALUES ${bookings.join(", ")};
		INSERT INTO payment VALUES ${payments.join(", ")};
		INSERT INTO lead VALUES ${leads.join(", ")};`;
}

const cents = { scale: 2, stored: "minor_units" } as const;
const createdAt = { kind: "time", column: "created_at", storage: "timestamptz" } as const;
const status = {
	kind: "string",
	column: "status",
	collation: "binary",
	values: ["confirmed", "cancelled", "pending"],
} as const;

/** The members that read the email column: the one the host guards, and every other way to it. */
const emailFields = (marked: boolean) => ({
	email: {
		kind: "string",
		column: "guest_email",
		collation: "ci",
		...(marked ? { sensitive: true } : {}),
	},
	/** A second field on the same column. */
	contact: { kind: "string", column: "guest_email", collation: "binary" },
	/** The address, or "(none)". */
	emailOrNone: {
		kind: "expr",
		expr: { fn: "coalesce", args: [{ col: "guest_email" }, { lit: "(none)" }] },
		type: "string",
	},
	emailLength: {
		kind: "expr",
		expr: { fn: "length", args: [{ col: "guest_email" }] },
		type: "number",
	},
});

/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
/** Whether a guest spent more than 5,000.00: a test of the column, as a `case`. */
const OVER_FIVE_THOUSAND = {
	case: [
		{
			when: { left: { col: "spend_cents" }, op: "gt", values: [500_000] },
			// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
			then: { lit: true },
		},
	],
	else: { lit: false },
};
/* oxlint-enable unicorn/no-thenable */

/** The members that read the spend column: a number, its bands, a test of it, and every kind of measure. */
const spendFields = (marked: boolean) => ({
	spend: {
		kind: "number",
		column: "spend_cents",
		buckets: [200_000, 500_000],
		format: { unit: "USD", minor: true },
		...(marked ? { sensitive: true } : {}),
	},
	spendBand: {
		kind: "bucket",
		of: "spend_cents",
		edges: [200_000, 500_000],
		labels: ["low", "mid", "high"],
	},
	bigSpender: { kind: "expr", expr: OVER_FIVE_THOUSAND, type: "boolean" },
});
const spendMeasures = {
	minSpend: { kind: "min", of: "spend_cents", numeric: cents, merge: "min" },
	maxSpend: { kind: "max", of: "spend_cents", numeric: cents, merge: "max" },
	sumSpend: { kind: "sum", of: "spend_cents", numeric: cents, merge: "sum" },
	avgSpend: { kind: "avg", of: "spend_cents", numeric: "float", merge: "none" },
	midSpend: { kind: "percentile", of: "spend_cents", p: 50, merge: "none" },
	spendAndFee: {
		kind: "sum",
		of: { op: "+", args: [{ col: "spend_cents" }, { col: "fee_cents" }] },
		numeric: cents,
		merge: "sum",
	},
	spendPerBooking: { kind: "ratio", numerator: "sumSpend", denominator: "count", merge: "none" },
} as const;

/** The members of each world that show the guarded column's values: what a host's `can` must name. */
export const SHOWING: Record<
	Column,
	{ dimensions: readonly string[]; measures: readonly string[] }
> = {
	email: {
		dimensions: [
			"booking.email",
			"booking.contact",
			"booking.emailOrNone",
			"booking.emailLength",
			"payment.guestEmail",
			"guest.email",
		],
		measures: [],
	},
	spend: {
		dimensions: ["booking.spend", "booking.spendBand", "booking.bigSpender"],
		measures: Object.keys(spendMeasures).map((name) => `booking.${name}`),
	},
};

/** The measures that read the guarded column and answer only a number: they stay open to everyone. */
export const COUNTING: Record<Column, readonly string[]> = {
	email: ["booking.guests"],
	spend: ["booking.spenders"],
};

/** The model of one world. `sensitive` marks one member; the rest are for the library to follow. */
function modelOf(world: World): Model {
	const marked = world.guard === "sensitive";
	const email = world.column === "email";
	return {
		version: 1,
		sources: {
			booking: {
				table: "booking",
				in: "main",
				key: ["id"],
				time: "createdAt",
				noun: { one: "booking", other: "bookings" },
				joins: {
					payments: { to: "payment", on: [["id", "booking_id"]], relationship: "one_to_many" },
				},
				measures: {
					count: { kind: "count", merge: "sum" },
					fees: { kind: "sum", of: "fee_cents", numeric: cents, merge: "sum" },
					...(email
						? { guests: { kind: "count", distinct: "guest_email", merge: "none" } }
						: {
								spenders: { kind: "count", distinct: "spend_cents", merge: "none" },
								...spendMeasures,
							}),
				},
				dimensions: {
					status,
					createdAt,
					...(email ? emailFields(marked) : spendFields(marked)),
				},
			},
			payment: {
				table: "payment",
				in: "main",
				key: ["id"],
				time: "createdAt",
				joins: {
					booking: { to: "booking", on: [["booking_id", "id"]], relationship: "many_to_one" },
				},
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					method: { kind: "string", column: "method", collation: "binary" },
					createdAt,
					...(email ? { guestEmail: { kind: "ref", join: "booking", label: "guest_email" } } : {}),
				},
			},
			/** Its key is the email itself: a row's key is the column's values. */
			...(email
				? {
						guest: {
							table: "guest",
							in: "main",
							key: ["email"],
							noun: { one: "guest", other: "guests" },
							measures: { count: { kind: "count", merge: "sum" } },
							dimensions: {
								tier: { kind: "string", column: "tier", collation: "binary" },
								email: {
									kind: "string",
									column: "email",
									collation: "binary",
									...(marked ? { sensitive: true } : {}),
								},
							},
						},
					}
				: {}),
			/** No field on the email at all: only a count of different ones. */
			lead: {
				table: "lead",
				in: "main",
				key: ["id"],
				time: "createdAt",
				measures: {
					count: { kind: "count", merge: "sum" },
					leads: { kind: "count", distinct: "lead_email", merge: "none" },
				},
				dimensions: {
					channel: { kind: "string", column: "channel", collation: "binary" },
					createdAt,
				},
			},
		},
		// A literal of a model, built from parts: the model check, run as the server starts, holds it to the type.
	} as Model;
}

const ROLES = { finance: ["finance"], success: ["success"] } as const;
export type Person = keyof typeof ROLES;
const VIEWERS: Record<Person, Viewer> = {
	finance: { id: "fin-1", roles: [...ROLES.finance] },
	success: { id: "suc-1", roles: [...ROLES.success] },
};

const widget = (kind: string, title: string, query: object) => ({
	kind,
	title,
	queries: { main: { kind: "aggregate", ...query } },
});
const short = (member: string) => member.replaceAll(".", "_");

/** A filter over every operator a guess could use. */
const filterOn = (member: string, also?: readonly string[]) => ({
	id: `f_${short(member)}`,
	label: member,
	kind: "filter",
	member,
	...(also === undefined ? {} : { also }),
	ops: ["equals", "in", "contains", "startsWith", "gt", "lt", "set"],
	values: "lookup",
	multi: true,
});

/**
 * One dashboard that reads the guarded column every way its world can: a tile grouped by each
 * field that shows it, a tile of each measure over it, a count beside them that reads none of
 * it, and a filter on each field. The same document serves in code and stored.
 */
export function documentOf(world: World): Doc {
	const { dimensions, measures } = SHOWING[world.column];
	const count = [{ id: "n", measure: "booking.count" }];
	const onBooking = dimensions.filter((member) => member.startsWith("booking."));
	const widgets = {
		count: widget("number", "Bookings", { source: "booking", measures: count }),
		byStatus: widget("bar", "By status", {
			source: "booking",
			measures: count,
			dimensions: [{ id: "s", member: "booking.status" }],
		}),
		...Object.fromEntries(
			onBooking.map((member) => [
				`by_${short(member)}`,
				widget("table", `By ${member}`, {
					source: "booking",
					measures: count,
					dimensions: [{ id: "d", member }],
				}),
			]),
		),
		...Object.fromEntries(
			[...measures, ...COUNTING[world.column]].map((measure) => [
				`of_${short(measure)}`,
				widget("table", `${measure} by status`, {
					source: "booking",
					measures: [{ id: "v", measure }],
					dimensions: [{ id: "s", member: "booking.status" }],
				}),
			]),
		),
		...(world.column === "email"
			? {
					payments: widget("table", "Payments by guest", {
						source: "payment",
						measures: [{ id: "n", measure: "payment.count" }],
						dimensions: [{ id: "g", member: "payment.guestEmail" }],
					}),
					paymentsJoined: widget("table", "Payments by the booking's email", {
						source: "payment",
						measures: [{ id: "n", measure: "payment.count" }],
						dimensions: [{ id: "g", member: "payment.booking.email" }],
					}),
					paymentCount: widget("number", "Payments", {
						source: "payment",
						measures: [{ id: "n", measure: "payment.count" }],
					}),
					guests: widget("table", "Guests by tier", {
						source: "guest",
						measures: [{ id: "n", measure: "guest.count" }],
						dimensions: [{ id: "t", member: "guest.tier" }],
					}),
				}
			: {}),
		leads: widget("table", "Leads by channel", {
			source: "lead",
			measures: [{ id: "v", measure: "lead.leads" }],
			dimensions: [{ id: "c", member: "lead.channel" }],
		}),
	};
	const controls = [
		filterOn("booking.status"),
		...onBooking.map((member) =>
			member === "booking.email" ? filterOn(member, ["payment.guestEmail"]) : filterOn(member),
		),
	];
	const layout = Object.keys(widgets).map((id, i) => ({ widget: id, x: 0, y: i * 4, w: 6, h: 4 }));
	// Built from the world's lists; the server checks it as it starts, as it does any code dashboard.
	return {
		specVersion: 1,
		meta: { title: "Desk" },
		tabs: [{ id: "main", title: "Main", layout }],
		widgets,
		controls,
		scope: { bySource: {} },
	} as unknown as Doc;
}

/** Every member id the model declares: what a host can be asked about. */
export function declaredMembers(model: Model): Set<string> {
	return new Set(
		Object.entries(model.sources).flatMap(([source, def]) =>
			[...Object.keys(def.measures), ...Object.keys(def.dimensions)].map(
				(name) => `${source}.${name}`,
			),
		),
	);
}

/** The member ids the model marks `sensitive`. */
export function markedMembers(model: Model): Set<string> {
	return new Set(
		Object.entries(model.sources).flatMap(([source, def]) =>
			[...Object.entries(def.measures), ...Object.entries(def.dimensions)]
				.filter(([, member]) => member.sensitive === true)
				.map(([name]) => `${source}.${name}`),
		),
	);
}

/** What the host was asked, so a law can read it back. */
export type Asked = { can: { verb: Verb; resource: Resource }[]; sensitive: string[] };

/**
 * The host's access for a world. Everyone may view, edit and manage every dashboard, so the
 * refused person can try every way in. Under `can`, the host refuses `success` each member that
 * shows the column, by name, and asks to be asked on every read. Under `sensitive`, `can` allows
 * everything and `sensitive` allows `finance` alone.
 */
function accessOf(world: World, asked: Asked) {
	const refused = new Set([...SHOWING[world.column].dimensions, ...SHOWING[world.column].measures]);
	const isSuccess = (viewer: Viewer) => viewer.roles?.includes("success") === true;
	const can = (viewer: Viewer, verb: Verb, resource: Resource) => {
		asked.can.push({ verb, resource });
		if (world.guard !== "can" || resource.kind !== "member") return true;
		return !(isSuccess(viewer) && refused.has(resource.id));
	};
	if (world.guard === "can") return { can, everyRead: true as const };
	return {
		can,
		sensitive: (viewer: Viewer, member: string) => {
			asked.sensitive.push(member);
			return viewer.roles?.includes("finance") === true;
		},
	};
}

/** One world on one database: its server, its handler, and what its host was asked. */
export async function serverOf(world: World, data: Data) {
	const db = new PGlite();
	await db.exec(foldFunctionSql());
	await db.exec(seed(data));
	const adapter = pgliteAdapter(db);
	await createTables(adapter);
	const asked: Asked = { can: [], sensitive: [] };
	const model = modelOf(world);
	let ids = 0;
	const dash = deriveDashboards({
		drill: true,
		secret: "k".repeat(32),
		model,
		database: adapter,
		viewer: (request: Request) => {
			const who = request.headers.get("x-viewer");
			return who === "finance" || who === "success" ? VIEWERS[who] : null;
		},
		access: accessOf(world, asked),
		connections: {
			main: postgresConnection({
				run: async (sql, params) =>
					(await db.query<unknown[]>(sql, [...params], { rowMode: "array" })).rows,
			}),
		},
		dashboards: [{ key: "desk", document: documentOf(world) }],
		plugins: [
			notes({
				store: memoryNotes({
					now: () => new Date("2026-11-20T00:00:00Z"),
					newId: () => `note-${String(++ids)}`,
				}),
			}),
		],
		itemLinks: {
			booking: "/bookings/{id}",
			...(world.column === "email" ? { guest: "/guests/{id}" } : {}),
		},
	});
	return { world, data, dash, model, asked, viewers: VIEWERS, close: () => db.close() };
}

export type Server = Awaited<ReturnType<typeof serverOf>>;
