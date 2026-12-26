import {
	canonical,
	type DashboardResponse,
	encodeContext,
	type OpenLine,
	type Picks,
	type TileLine,
	type TileRequest,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { contextKeyFor, type DashboardsClient, DashboardsError, type Opening } from "../src/client";
import { boardReads } from "../src/opening";
import { doc, fakeClient, receipt } from "./fake";

// An opening answers several reads at once, and a board may be given any: one of another context,
// dashboard, version or picks, with other tiles, cut off anywhere, refused in parts. Whatever it
// is, each read answers what asking for it alone answers.

const CONTEXT = { team: "north" };
const PICKED: Picks = { status: { op: "equals", values: ["open"] } };

const boardOf = (id: string, version: number, ours = true): DashboardResponse => ({
	id,
	version,
	document: doc,
	can: { edit: false, manage: !ours },
	tilesAfter: true,
});

/** What a tile is read under. `ours`: under the board's own context. */
type Under = { dashboardId: string; version: number; picks: Picks; ours: boolean };

/** A tile's answer: its own for every view, and refused for one widget in three. */
function answerOf({ widgetId }: TileRequest, under: Under, i: number): TileLine {
	if (Number(widgetId.slice(1)) % 3 === 0)
		return { i, ok: false, error: { code: "FORBIDDEN", message: `Not yours: ${widgetId}` } };
	const text = canonical([widgetId, under.dashboardId, under.version, under.picks, under.ours]);
	const columns = [{ id: "m", role: "measure", label: text, type: "int" }] as const;
	return {
		i,
		ok: true,
		result: {
			widgetId,
			status: "complete",
			columns: [...columns],
			rows: [[{ t: "int", v: "1" }]],
			receipt,
		},
	};
}

const viewOf = (request: TilesRequest): Under => ({
	dashboardId: request.dashboardId,
	version: request.version ?? 0,
	picks: request.picks ?? {},
	ours: true,
});

/** A client that answers every read on its own, and keeps the tiles each request asked for. */
function clientOf(asked: string[][]): DashboardsClient {
	return {
		...fakeClient([]),
		contextKey: contextKeyFor(CONTEXT),
		getDashboard: (id) => Promise.resolve(boardOf(id, 1)),
		listNotes: () => Promise.resolve({ notes: [] }),
		tiles: async function* (request) {
			const tiles = [...request.tiles, ...(request.after ?? [])];
			asked.push(tiles.map((tile) => tile.widgetId));
			await Promise.resolve();
			yield* tiles.map((tile, i) => answerOf(tile, viewOf(request), i));
			yield { done: true };
		},
	};
}

/** What the board asks for its tiles under. */
const VIEW = { dashboardId: "board", version: 1, picks: {} };

type Given = Under & {
	widgets: readonly number[];
	/** The order its tiles answer in, by place. */
	order: readonly number[];
	metaRefused: boolean;
	/** The lines that come before it breaks off; all of them when more than it has. */
	cut: number;
};

const idsOf = (widgets: readonly number[]) => widgets.map((i) => ({ widgetId: `w${String(i)}` }));

function openingOf(given: Given): Opening {
	const tiles = idsOf(given.widgets);
	const meta: OpenLine = given.metaRefused
		? { beside: "/meta", ok: false, error: { code: "FORBIDDEN", message: "No." } }
		: { beside: "/meta", ok: true, result: "the model, as opened" };
	const lines: OpenLine[] = [
		{
			opened: {
				context: encodeContext(given.ours ? CONTEXT : { team: "south" }),
				picks: given.picks,
				tiles,
				beside: ["/meta"],
				dashboard: boardOf(given.dashboardId, given.version, given.ours),
			},
		},
		meta,
		...given.order.flatMap((at) => {
			const tile = tiles[at];
			return tile === undefined ? [] : [answerOf(tile, given, at)];
		}),
		{ done: true },
	];
	return {
		lines: async function* () {
			await Promise.resolve();
			yield* lines.slice(0, given.cut);
			if (given.cut < lines.length) throw new Error("Cut off.");
		},
		stop: () => {},
	};
}

const widgets = fc.uniqueArray(fc.nat({ max: 9 }), { maxLength: 8 });
const picks = fc.constantFrom<Picks>({}, PICKED);
const opening = widgets.chain((opened) =>
	fc.record({
		ours: fc.boolean(),
		dashboardId: fc.constantFrom("board", "other"),
		version: fc.constantFrom(1, 2),
		picks,
		widgets: fc.constant(opened),
		order: fc.shuffledSubarray([...opened.keys()], { minLength: opened.length }),
		metaRefused: fc.boolean(),
		cut: fc.nat({ max: 12 }),
	}),
);

/** What a tiles request answered, by widget, as text; a widget answered twice is there twice. */
async function answersOf(lines: AsyncIterable<TileLine>, tiles: readonly TileRequest[]) {
	const answers: string[] = [];
	for await (const line of lines)
		if ("i" in line) answers.push(canonical([tiles[line.i]?.widgetId, { ...line, i: 0 }]));
	return answers.toSorted();
}

describe("a board given an opening", () => {
	it("has each tile answered once, exactly as asking for it alone answers it", async () => {
		await fc.assert(
			fc.asyncProperty(opening, widgets, widgets, picks, async (given, first, rest, picked) => {
				const after = idsOf(rest.filter((i) => !first.includes(i)));
				const tiles = idsOf(first);
				const request = { dashboardId: "board", version: 1, picks: picked, tiles, after };
				const all = [...tiles, ...after];
				const reads = boardReads(clientOf([]), openingOf(given));
				const alone = clientOf([]).tiles(request);
				expect(await answersOf(reads.tiles(request), all)).toEqual(await answersOf(alone, all));
				// Taken once: a refresh of the same tiles reads them again.
				const again = clientOf([]).tiles(request);
				expect(await answersOf(reads.tiles(request), all)).toEqual(await answersOf(again, all));
			}),
			{ numRuns: 400, seed: 20261226 },
		);
	});

	it("has the dashboard, the model and the notes, whatever part of them it carried", async () => {
		await fc.assert(
			fc.asyncProperty(opening, async (given) => {
				const client = clientOf([]);
				const reads = boardReads(client, openingOf(given));
				expect(await reads.dashboard("board")).toMatchObject({
					id: "board",
					can: { manage: false },
				});
				expect([await client.meta(), "the model, as opened"]).toContainEqual(await reads.meta());
				expect(await reads.meta()).toEqual(await client.meta());
				expect(await reads.notes("board")).toEqual({ notes: [] });
			}),
			{ numRuns: 200, seed: 20261227 },
		);
	});

	it.each([400, 404])("reads part by part from a server that opens none (%i)", async (status) => {
		const asked: string[][] = [];
		const refused: Opening = {
			lines: async function* () {
				const error = { code: "NOT_FOUND", message: "No such path." } as const;
				yield* await Promise.reject<OpenLine[]>(new DashboardsError(status, error));
			},
			stop: () => {},
		};
		const opened: string[] = [];
		const client = {
			...clientOf(asked),
			open: ({ dashboardId }: { dashboardId: string }) => {
				opened.push(dashboardId);
				return refused;
			},
		};
		const reads = boardReads(client);
		const opensWith = { tab: { first: 6, after: 44 }, beside: ["/meta"] };
		expect(await reads.dashboard("board", opensWith)).toEqual(boardOf("board", 1));
		expect(await reads.meta()).toEqual(await client.meta());
		const tiles = idsOf([1, 2]);
		expect(await answersOf(reads.tiles({ ...VIEW, tiles }), tiles)).toHaveLength(2);
		// It is not tried again: the next read of the dashboard asks for that alone.
		await reads.dashboard("board", opensWith);
		expect({ opened, asked }).toEqual({ opened: ["board"], asked: [["w1", "w2"]] });
	});

	it("asks for nothing the opening answers, and only for what it does not", async () => {
		await fc.assert(
			fc.asyncProperty(widgets, widgets, async (opened, wanted) => {
				fc.pre(opened.length > 0);
				const asked: string[][] = [];
				const under = { ...VIEW, ours: true };
				const whole = { metaRefused: false, cut: 99, order: [...opened.keys()] };
				const reads = boardReads(
					clientOf(asked),
					openingOf({ ...under, ...whole, widgets: opened }),
				);
				await answersOf(reads.tiles({ ...VIEW, tiles: idsOf(wanted) }), idsOf(wanted));
				const others = idsOf(wanted.filter((i) => !opened.includes(i)));
				expect(asked.flat()).toEqual(others.map((tile) => tile.widgetId));
				expect(asked.length).toBeLessThanOrEqual(1);
			}),
			{ numRuns: 200, seed: 20261228 },
		);
	});

	/** An opening of two tiles that says when it is ended, and never ends by itself. */
	const heldOpen = (given: Partial<Given>) => {
		const whole = { ...VIEW, ours: true, metaRefused: false, cut: 3, order: [0], widgets: [1, 2] };
		const { lines } = openingOf({ ...whole, ...given });
		const ended = Promise.withResolvers<string>();
		return {
			ended: ended.promise,
			opening: {
				lines: async function* () {
					try {
						yield* lines();
					} catch {
						// Where the other cuts off, this one says nothing more until it is ended.
						await ended.promise;
					}
				},
				stop: () => {
					ended.resolve("ended");
				},
			},
		};
	};

	it("ends an opening once nobody will read the rest of it", async () => {
		const ofAnother = heldOpen({ ours: false });
		await boardReads(clientOf([]), ofAnother.opening).dashboard("board");
		expect(await ofAnother.ended).toBe("ended");

		// It opened two tiles, and this tab shows one of them, or neither.
		for (const wanted of [[1], [5]]) {
			const tab = heldOpen({});
			const reads = boardReads(clientOf([]), tab.opening);
			const tiles = idsOf(wanted);
			// oxlint-disable-next-line no-await-in-loop -- one tab after the other
			expect(await answersOf(reads.tiles({ ...VIEW, tiles }), tiles)).toHaveLength(1);
			// oxlint-disable-next-line no-await-in-loop -- as above
			expect(await tab.ended).toBe("ended");
		}
	});

	it("reads an opening whose tiles are all its own to its last line", async () => {
		const whole = { ...VIEW, ours: true, metaRefused: false, cut: 99, order: [0, 1] };
		const given = openingOf({ ...whole, widgets: [1, 2] });
		const came: OpenLine[] = [];
		const watched: Opening = {
			...given,
			lines: async function* () {
				for await (const line of given.lines()) {
					came.push(line);
					yield line;
				}
			},
		};
		const tiles = idsOf([1, 2]);
		await answersOf(boardReads(clientOf([]), watched).tiles({ ...VIEW, tiles }), tiles);
		await expect.poll(() => came.at(-1)).toEqual({ done: true });
	});
});
