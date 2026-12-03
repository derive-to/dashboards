import { describe, expect, it } from "vitest";
import { type Answer, DASHBOARD, type Rules, serverWith, type World } from "./reader-world";

/**
 * A drill tells its reader the truth about what it can show them, and shows them only that:
 * whether the rows behind a mark open for this reader (`can.items`), which view a small group
 * opens on, and what each page of a ratio's rows passes.
 */

type Who = "staff" | "finance";

/** A tile of the world's dashboard, as one person draws it. */
const tileOf = (world: World, widgetId: string, who: Who = "staff") =>
	world.call("/dashboards/tile", who, { dashboardId: DASHBOARD, widgetId });

/** A drill of a tile's whole answer, by a view, with whatever more the body takes. */
function drillOf(
	world: World,
	drawn: { widgetId: string; tile: Answer; entry: string },
	body: { view: object; who?: Who; page?: object; summary?: false; state?: unknown },
) {
	const origin = { kind: "dashboard", dashboardId: DASHBOARD, widgetId: drawn.widgetId, picks: {} };
	const state = body.state ?? {
		origin,
		entry: drawn.entry,
		execution: drawn.tile.drill?.execution ?? "",
		path: [],
		view: body.view,
	};
	return world.call("/dashboards/drill", body.who ?? "staff", {
		state,
		...(body.page === undefined ? {} : { page: body.page }),
		...(body.summary === undefined ? {} : { summary: body.summary }),
	});
}

/** The view a drill picks for itself: a Breakdown that names no field. */
const FIRST = { by: "breakdown" };

describe("the rows behind a tile that shows nothing sensitive, on a source whose time is sensitive", () => {
	const rules: Rules = { shape: { sensitiveTime: true } };

	it("still open for a viewer refused the time: they come in key order", async () => {
		const world = serverWith(rules);
		const rows = await world.call("/dashboards/records", "staff", {
			dashboardId: DASHBOARD,
			widgetId: "byPriority",
		});
		expect(rows.status).toBe(200);
		expect(rows.body.rows?.length).toBe(4);
	});

	it("open as a small group's first view, as the summary says they can", async () => {
		const world = serverWith(rules);
		const tile = await tileOf(world, "byPriority");
		expect(tile.body.drill?.withoutItems).toBeUndefined();
		const drill = await drillOf(
			world,
			{ widgetId: "byPriority", tile: tile.body, entry: "m1" },
			{ view: FIRST },
		);
		expect(drill.status).toBe(200);
		expect(drill.body.summary?.can.items).toEqual({ ok: true });
		expect(drill.body.view?.by).toBe("items");
		expect(drill.body.view?.items?.length).toBe(4);
	});
});

describe("a drill whose reader may not read what its rows are listed by, where the host asks on every read", () => {
	it.each([
		["the field the rows are ordered by", "member:task.createdAt", "byPriority", "m1"],
		["the field a count of different values lists them by", "member:task.status", "statuses", "m1"],
	])(
		"says its rows do not open for them, and opens on a view they may read: %s",
		async (_what, refuse, widgetId, entry) => {
			const world = serverWith({ everyRead: true, refuse: [refuse] });
			const tile = await tileOf(world, widgetId);
			expect(tile.status).toBe(200);
			const drill = await drillOf(world, { widgetId, tile: tile.body, entry }, { view: FIRST });
			expect(drill.status).toBe(200);
			expect(drill.body.summary?.can.items).toMatchObject({ ok: false, code: "RECORDS_DENIED" });
			expect(drill.body.view?.by).toBe("breakdown");
			// Asked for outright, the rows are refused as the summary said, never with a 403.
			const items = await drillOf(
				world,
				{ widgetId, tile: tile.body, entry },
				{ view: { by: "items" } },
			);
			expect(items.status).toBe(400);
			expect(items.body.error?.code).toBe("DRILL_UNSUPPORTED");
		},
	);

	it("says with the tile's own answer that its rows do not open", async () => {
		const world = serverWith({ everyRead: true, refuse: ["member:task.createdAt"] });
		expect((await tileOf(world, "byPriority")).body.drill?.withoutItems).toEqual(["m1"]);
		const allowed = serverWith({ everyRead: true });
		expect((await tileOf(allowed, "byPriority")).body.drill?.withoutItems).toBeUndefined();
	});

	it("opens them for a reader the host allows", async () => {
		const world = serverWith({ everyRead: true });
		const tile = await tileOf(world, "statuses");
		const drill = await drillOf(
			world,
			{ widgetId: "statuses", tile: tile.body, entry: "m1" },
			{ view: FIRST },
		);
		expect(drill.body.summary?.can.items).toEqual({ ok: true });
		expect(drill.body.view?.by).toBe("items");
	});
});

/** The ids among `ids` the host was asked about more than once. */
const twice = (ids: readonly string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);

describe("one drill, where the host asks on every read", () => {
	const rules: Rules = {
		everyRead: true,
		shape: { records: { columns: ["priority", "ownerId", "ownerTeam"] } },
	};

	it.each([
		["the rows of a tile, whose columns read another source", "byPriority"],
		["a count's different values, each linked to its row of another source", "owners"],
	])("asks about each source and member once: %s", async (_what, widgetId) => {
		const world = serverWith(rules);
		const tile = await tileOf(world, widgetId);
		world.asked.length = 0;
		const rows = await drillOf(
			world,
			{ widgetId, tile: tile.body, entry: "m1" },
			{ view: { by: "items" } },
		);
		expect(rows.status).toBe(200);
		expect(twice(world.askedOf("source"))).toEqual([]);
		expect(twice(world.askedOf("member"))).toEqual([]);
		// Not vacuous: the drill does read the people a task's owner is one of.
		expect(world.askedOf("source").toSorted()).toEqual(["person", "task"]);
	});
});

describe.each([
	[
		"sensitive",
		{
			shape: { sensitiveStatus: true },
			sensitive: "finance",
			staffSensitive: true,
		} satisfies Rules,
		(world: World) => {
			world.rules.staffSensitive = false;
		},
		'"task.status" is sensitive.',
	],
	[
		"can",
		{} satisfies Rules,
		(world: World) => {
			world.rules.refuse = ["member:task.status"];
		},
		'You cannot read the member "task.status".',
	],
] as const)(
	"a ratio's rows, each marked when its numerator counts it, guarded by %s",
	(_guard, rules, revoke, refusal) => {
		const drawn = async (world: World) => {
			const tile = await tileOf(world, "doneShare");
			return { widgetId: "doneShare", tile: tile.body, entry: "m1" };
		};
		const ITEMS = { by: "items" };

		it("pass on every page what the first page passes: a reader refused after it is refused the next", async () => {
			const world = serverWith(rules);
			const tile = await drawn(world);
			const first = await drillOf(world, tile, { view: ITEMS, page: { limit: 2 } });
			expect(first.status).toBe(200);
			expect(first.body.view?.items?.length).toBe(2);
			const next = first.body.view?.next;
			expect(next).toBeDefined();
			// The numerator counts the done tasks: what its condition reads is taken away.
			revoke(world);
			const later = await drillOf(world, tile, {
				view: ITEMS,
				state: first.body.state,
				page: { after: next, limit: 2 },
				summary: false,
			});
			expect(later.status).toBe(403);
			expect(later.body.error?.message).toBe(refusal);
		});

		it("go on to the next page for a reader who is still allowed", async () => {
			const world = serverWith(rules);
			const tile = await drawn(world);
			const first = await drillOf(world, tile, { view: ITEMS, page: { limit: 2 } });
			const later = await drillOf(world, tile, {
				view: ITEMS,
				state: first.body.state,
				page: { after: first.body.view?.next, limit: 2 },
				summary: false,
			});
			expect(later.status).toBe(200);
			expect(later.body.view?.items?.length).toBe(2);
		});
	},
);
