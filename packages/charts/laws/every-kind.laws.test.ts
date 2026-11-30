import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BAD, type Env, GOOD, measure, type Scene } from "../src/index";
import { LINE, TEXT } from "../src/theme";
import { envsWithin, headers } from "./arbitraries";
import { env, GERMAN, KINDS, sized } from "./every-kind";
import { flat, of, pastHeader, stopsOf, texts } from "./scene";
import { doubled, outside } from "./scene-laws";

/**
 * What every one of the eighteen kinds keeps, on one small input each, side by side so no kind is
 * held to less than another: in a tiny room it draws nothing outside the picture, its header
 * too; with nothing to draw it is its header alone, or its header and one muted line saying why
 * in the host's words, and still says what it is of (a kind that names in rows each thing with
 * no value names them, and draws nothing else); two things with one label and different keys
 * are two things to a pointer, both drawn; its summary is English whatever words the host
 * draws with; a stop's items are keyed as one table; in German every number it writes itself
 * is German and its summary's counts English; and among values too close to write apart it
 * names no highest, no rise and no fall, and colours none good or bad.
 */

/**
 * Every item key that names two things within one plot: within a plot (a scene of panels keeps
 * one for each panel) an item's key is one column of a table, and keeps one label in every stop.
 */
function relabelled(scene: Scene): string[] {
	const labels = new Map<string, Set<string>>();
	for (const stop of stopsOf(scene))
		for (const item of stop.items) {
			const column = `${JSON.stringify(stop.plot)} ${item.key}`;
			labels.set(column, new Set([...(labels.get(column) ?? []), item.label]));
		}
	return [...labels].flatMap(([column, set]) => (set.size > 1 ? [column] : []));
}

/** The keys two things of one label must have apart: their stops', or their items' in each stop. */
function parted(scene: Scene, apart: "stops" | "items"): string[][] {
	if (apart === "stops") return [stopsOf(scene).map((stop) => stop.key)];
	return stopsOf(scene).map((stop) => stop.items.map((item) => item.key));
}

/** How many things each list holds apart: one count a list. */
const apartIn = (lists: readonly (readonly string[])[]) => lists.map((list) => new Set(list).size);

/** Every number written in a scene and its stops, past its header: the host's words are its own. */
function written(scene: Scene): string[] {
	const words = flat(scene.nodes).flatMap((n) =>
		n.kind === "text" && n.part !== "header" ? [n.text, ...(n.runs ?? []).map((r) => r.text)] : [],
	);
	const said = stopsOf(scene).flatMap((stop) => [
		...(stop.note === undefined ? [] : [stop.note]),
		...stop.items.flatMap((item) => [
			item.value,
			...(item.aside === undefined ? [] : [item.aside]),
		]),
	]);
	return [...words, ...said];
}

/** A percent, a grouped number or a decimal written the English way: "4%", "1,200", "1.5". */
const ENGLISH_NUMBER = /\d%|\d,\d{3}(?!\d)|\d\.\d{1,2}(?![\d.])/u;

/** The counts a summary says of things ("1,200 rows"), as written. */
const countsIn = (summary: string) =>
	[
		...summary.matchAll(
			/(?<count>\d[\d.,]*) (?:rows?|steps?|points?|values?|columns?|series|cells?|bars?|bins?|parts?|nodes?|paths?|stages?|groups?)\b/gu,
		),
	].map((found) => found.groups?.count ?? "");

/** Every paint of good or bad a scene uses, on a mark, a run of words or a stop's item. */
function judged(scene: Scene): string[] {
	const paints = flat(scene.nodes).flatMap((n) => [
		...("fill" in n && typeof n.fill === "string" ? [n.fill] : []),
		...("stroke" in n && typeof n.stroke === "string" ? [n.stroke] : []),
		...(n.kind === "text"
			? (n.runs ?? []).flatMap((r) => (r.fill === undefined ? [] : [r.fill]))
			: []),
	]);
	const items = stopsOf(scene).flatMap((stop) => stop.items.map((item) => item.color));
	return [...paints, ...items].filter((paint) => paint === GOOD || paint === BAD);
}

/** What a summary may not say of values that read alike: that one is the most, or moved. */
const RANKED =
	/\b(?:Highest|Lowest|Largest|largest|moved most|Up|Down|rose|fell|rise|fall|better|worse)\b/u;

const GERMANY: Env = { ...env, locale: "de-DE" };
const euro = measure("Umsatz", { currency: "EUR", locale: "de-DE" });
/** A few values, and very many with every other one missing, so a summary counts past a thousand. */
const FEW = [1500, 1200, 1250, 900];
const MANY = Array.from({ length: 2400 }, (_v, i) => (i % 2 === 0 ? 1500 + i : null));
/** Values closer together than dollars can write apart: each reads $100. */
const CLOSE = [100, 100.0004, 100.0008];
const dollars = measure("Revenue", { currency: "USD", better: "up" });

/** The lines a chart that draws nothing writes past its header: the one saying why, or none. */
const said = (why: string | undefined): string[] => (why === undefined ? [] : [why]);

describe.each(Object.entries(KINDS))("a %s chart", (_name, kind) => {
	it.each([
		[40, 30],
		[120, 40],
	])("at %i by %i draws nothing outside the picture, its header neither", (width, height) => {
		const small = sized(width, height);
		expect(outside(kind.draw(small), small)).toEqual([]);
	});

	it.each([
		...(kind.missingNamed === undefined && kind.missingDates === undefined
			? [["every value missing", kind.missing, said(kind.why?.missing)] as const]
			: []),
		["no rows at all", kind.empty, said(kind.why?.empty)] as const,
	])(
		"with %s is its header alone, or its header and one muted line saying why, still saying what it is of",
		(_case, draw, why) => {
			const scene = draw(env);
			expect(pastHeader(scene)).toEqual(why.map(() => "more"));
			expect(texts(scene, "more")).toEqual(why);
			expect(scene.summary).toMatch(/Revenue.*\.$/su);
		},
	);

	it.each(kind.why === undefined ? [] : [[kind.empty, said(GERMAN.noRows)] as const])(
		"with no rows at all says why in the host's own words",
		(draw, why) => {
			expect(texts(draw({ ...env, words: GERMAN }), "more")).toEqual(why);
		},
	);

	it.each(kind.missingDates === undefined ? [] : [kind.missingDates])(
		"preserves known dates when every value is missing",
		(...dates) => {
			const scene = kind.missing(env);
			const edges = of(scene, "grid", "path").filter((edge) => edge.dash !== undefined);
			expect(edges.map((edge) => edge.key)).toEqual(dates);
			expect(stopsOf(scene).map((s) => [s.key, s.items])).toEqual(dates.map((d) => [d, []]));
		},
	);

	it.each(kind.missingNamed === undefined ? [] : [kind.missingNamed])(
		"with every value missing names each thing given and why, with no mark and no stop",
		(...names) => {
			const scene = kind.missing(env);
			const words = flat(scene.nodes).filter((n) => n.part !== "header");
			expect(words.filter((n) => n.kind !== "text")).toEqual([]);
			expect(
				words.flatMap((n) => (n.part === "name" && n.kind === "text" ? [n.text] : [])),
			).toEqual(names);
			expect(stopsOf(scene)).toEqual([]);
			expect(scene.summary).toMatch(/Revenue.*\.$/su);
		},
	);

	it("says its summary in English, whatever words the host draws with", () => {
		expect(kind.draw({ ...env, words: GERMAN }).summary).toBe(kind.draw(env).summary);
	});

	it("keys a stop's items as one table: no key twice in a stop, one label a key in a plot", () => {
		const scene = kind.draw(env);
		expect(doubled(scene)).toEqual([]);
		expect(relabelled(scene)).toEqual([]);
	});

	it.each([
		["a few values", FEW],
		["very many", MANY],
	])(
		"in German, from %s, writes its numbers the German way and counts in English",
		(_c, values) => {
			const scene = kind.from(values, euro, GERMANY);
			expect(written(scene).filter((text) => ENGLISH_NUMBER.test(text))).toEqual([]);
			expect(
				countsIn(scene.summary).filter((count) => !/^\d{1,3}(?:,\d{3})*$/u.test(count)),
			).toEqual([]);
		},
	);

	// A waterfall writes each change between the values by its own figures (+$0.0004), as every
	// number that is not zero is written, so its changes are rises the way they read.
	it("among values too close to write apart names no highest, and no rise or fall, good or bad, but a change it writes", () => {
		const scene = kind.from(CLOSE, dollars, env);
		expect(scene.summary).not.toMatch(RANKED);
		expect(judged(scene).length > 0).toBe(_name === "waterfall");
	});
});

describe.each(
	Object.entries(KINDS).flatMap(([name, kind]) =>
		kind.twins === undefined ? [] : [[name, kind.twins] as const],
	),
)("a %s chart", (_name, twins) => {
	it("tells two things of one label apart by their keys: a stop for each, or an item for each in every stop", () => {
		const keys = parted(twins.draw(env), twins.apart);
		expect(keys.length).toBeGreaterThan(0);
		expect(apartIn(keys)).toEqual(keys.map(() => twins.count));
	});
});

/** The kinds that say why they draw nothing when they have data and no room: a whole, a stack, a flow, a swarm. */
const ROOMED = [
	"parts",
	"treemap",
	"stack",
	"flow",
	"swarm",
	"slope",
	"calendar",
	"density",
	"chord",
	"loom",
] as const;

/** Any size, from far too small for anything past a header to a wide page. */
const anySize = envsWithin([20, 1400], [20, 900]);

/** What a chart with no room for its plot writes where the plot would be. */
const TOO_SMALL = "Too small to draw";

/**
 * Whether a picture has room for nothing past its header: the room under it (a bare chart's
 * plot) is lower than a line of the small grey words, or too narrow for the whole line that it
 * is too small to draw, which is written whole or not at all.
 */
const noRoom = (scene: Scene, at: Env) =>
	scene.plot.height < LINE.tick || at.measure(TOO_SMALL, TEXT.tick) > scene.plot.width + 0.01;

/**
 * What is wrong with a chart that has data, at its size: nothing when it draws its plot (a
 * pointer finds something), says in one muted line that it is too small to draw, or is its
 * header alone in a picture with no room past it for that line.
 */
function roomless(scene: Scene, at: Env): string[] {
	const past = pastHeader(scene);
	if (stopsOf(scene).length > 0) return [];
	const [line] = of(scene, "more", "text");
	if (past.length === 1 && line?.text === TOO_SMALL) return [];
	if (past.length === 0 && noRoom(scene, at)) return [];
	return [
		`at ${String(at.width)} by ${String(at.height)}: ${past.join()} ${texts(scene, "more").join()}`,
	];
}

describe.each(
	ROOMED.flatMap((name) => {
		const kind = KINDS[name];
		return kind === undefined ? [] : [[name, kind] as const];
	}),
)("a %s chart with data", (_name, kind) => {
	it("at every size draws its plot, or says in one muted line it is too small to draw, or has room for nothing past its header", () => {
		fc.assert(
			fc.property(anySize, headers, (at, header) => {
				expect(roomless(kind.headed(header, at), at)).toEqual([]);
			}),
			{
				examples: [
					[sized(160, 100), {}],
					[sized(160, 100), { title: "A title" }],
					[sized(120, 60), {}],
				],
			},
		);
	});
});
