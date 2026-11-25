import { type FlowData, pairKey, type Scene, type TextNode, type Value } from "../src/index";
import { settled } from "./arbitraries";
import { of, stopsOf } from "./scene";

// What a flow says of what it cannot draw whole, read off the scene and held to the law's own
// reading of the links given, never with the chart's own code: every link with nothing to draw,
// and every node the host names that no link has, is a row of the reader's table with why and
// is named under the plot and in the summary; a node a link with no value enters or leaves, and a
// path one of whose links has none, is written as at least its value and has no share; a share
// is never more than its whole; and a label sets its name apart from its numbers, so a name in
// any script cannot move them. The words are written out here as a reader reads them.

/** Why a link has nothing to draw, by the law's own rule; nothing for one with a value above zero. */
function whyOf(value: Value): string | undefined {
	const read = settled(value);
	if (read === null) return "no value";
	if (read < 0) return "below zero, not drawn";
	return read === 0 ? "0%" : undefined;
}

/** A node's name: the host's, else its key. */
const namer = (flow: FlowData<Value>) => {
	const names = new Map<string, string>();
	for (const node of flow.nodes ?? [])
		if (!names.has(node.key)) names.set(node.key, node.label ?? node.key);
	return (key: string) => names.get(key) ?? key;
};

/** A row of a reader's table, as the law compares it: its title and what it says in place of a share. */
type Unseen = { title: string; why: string | undefined };

/** Rows sorted so two lists of the same rows compare equal. */
const sorted = (rows: readonly Unseen[]) =>
	rows.toSorted((a, b) =>
		`${a.title}\u0000${String(a.why)}` < `${b.title}\u0000${String(b.why)}` ? -1 : 1,
	);

/** The nodes the host names that no link has, each by its first entry. */
function unlinkedOf(flow: FlowData<Value>) {
	const keys = new Set(flow.links.flatMap((link) => [link.from, link.to]));
	return (flow.nodes ?? []).filter((node) => !keys.has(node.key));
}

/**
 * The rows the flow owes the table: one for each pair of nodes and each reason it has a link not
 * drawn, and one for each node the host names that no link has.
 */
function unseenOwed(flow: FlowData<Value>): Unseen[] {
	const name = namer(flow);
	const rows = new Map<string, Unseen>();
	for (const link of flow.links) {
		const why = whyOf(link.value);
		if (why === undefined) continue;
		const title = `${name(link.from)} to ${name(link.to)}`;
		rows.set(pairKey(pairKey(link.from, link.to), why), { title, why });
	}
	const nodes = unlinkedOf(flow).map((node) => ({
		title: node.label ?? node.key,
		why: "no paths",
	}));
	return sorted([...rows.values(), ...nodes]);
}

/** The rows of the table that no mark stands for, as the scene gives them. */
const unseenRead = (scene: Scene): Unseen[] =>
	sorted(
		(scene.hover?.unseen ?? []).map((row) => ({
			title: row.title,
			why: row.items.find((item) => item.key === "share")?.value,
		})),
	);

/** The words that open the line under the plot naming what is not drawn, by why. */
const LINE = /^(?:No value|Below zero|Zero|No paths): /u;

/** The sentence of a summary that names the nodes the host names that no link has. */
const NO_PATHS = /(?:^|\. )No paths: /u;

/**
 * Every way a flow fails to name what it does not draw: a summary that names nodes with no
 * paths when the host named none, or none when it did; and, drawn, its reader's table not
 * holding a row for each pair of nodes and each reason a link is not drawn, and each node with
 * no paths, with why, or no line under the plot naming them. A flow that draws nothing has no
 * table and no line.
 */
export function unnamed(scene: Scene, flow: FlowData<Value>): string[] {
	const said = NO_PATHS.test(scene.summary) === unlinkedOf(flow).length > 0;
	const summary = said ? [] : [`the summary names nodes with no paths wrongly: ${scene.summary}`];
	if (scene.hover === undefined) return summary;
	const owed = unseenOwed(flow);
	const read = unseenRead(scene);
	const table =
		JSON.stringify(read) === JSON.stringify(owed)
			? []
			: [`the table holds ${JSON.stringify(read)}, not ${JSON.stringify(owed)}`];
	const lined = of(scene, "more", "text").some((line) => LINE.test(line.full ?? line.text));
	return [...summary, ...table, ...(owed.length > 0 && !lined ? ["no line names them"] : [])];
}

/** The nodes a link with no value enters or leaves, and the pairs of nodes with such a link. */
function openOf(flow: FlowData<Value>) {
	const nodes = new Set<string>();
	const pairs = new Set<string>();
	for (const link of flow.links) {
		if (settled(link.value) !== null) continue;
		nodes.add(link.from);
		nodes.add(link.to);
		pairs.add(pairKey(link.from, link.to));
	}
	return { nodes, pairs };
}

const AT_LEAST = "at least ";

/** What is wrong with one stop of a thing known only to be at least its value, or of one known whole. */
function stopFaults(items: readonly { key: string; value: string }[], open: boolean): string[] {
	const value = items.find((item) => item.key === "value")?.value ?? "";
	const shares = items.filter((item) => item.key === "share" || item.key === "source");
	if (!open) return value.startsWith(AT_LEAST) ? [`is written ${value}`] : [];
	return [
		...(value.startsWith(AT_LEAST) ? [] : [`is written ${value}, not at least it`]),
		...shares.map((item) => `has a share, ${item.value}`),
	];
}

/**
 * Every node and path a pointer finds that breaks "a missing value is not zero": a node a link
 * with no value enters or leaves, or a path one of whose links has none, not written as at
 * least its value, or with a share; or one with every value known written as at least it. A
 * node's label is held to the same: "≥" before its value, and no share. Other, which holds
 * nodes the law does not follow, is left out.
 */
export function notAtLeast(scene: Scene, flow: FlowData<Value>): string[] {
	const open = openOf(flow);
	const keys = new Set(flow.links.flatMap((link) => [link.from, link.to]));
	const pairs = new Set(flow.links.map((link) => pairKey(link.from, link.to)));
	const stops = stopsOf(scene).flatMap((stop) => {
		const node = keys.has(stop.key);
		if (!node && !pairs.has(stop.key)) return [];
		const opened = node ? open.nodes.has(stop.key) : open.pairs.has(stop.key);
		return stopFaults(stop.items, opened).map((fault) => `${stop.key} ${fault}`);
	});
	const labels = of(scene, "name", "text").flatMap((label) =>
		keys.has(label.key ?? "") ? labelFaults(label, open.nodes.has(label.key ?? "")) : [],
	);
	return [...stops, ...labels];
}

/**
 * What is wrong with a node's label that writes its value: "≥" before the value of a node known
 * only to be at least it, with no share after; no "≥" before one whose value is known.
 */
function labelFaults(label: TextNode, opened: boolean): string[] {
	const runs = label.runs ?? [];
	if (runs.length < 2) return [];
	const marked = runs[1]?.text.startsWith(" ≥ ") === true;
	const fine = opened ? marked && runs.length === 2 : !marked;
	return fine ? [] : [`${label.text} is labelled as if its value were ${opened ? "known" : "not"}`];
}

/** A share as written, as a number of percent: "33%" is 33, "<0.01%" a hair above none. */
const percentIn = (text: string) => Number(text.replaceAll(/[<%,· ]/gu, ""));

/** Every share a flow writes that is more than its whole: on a label, or told to a pointer. */
export function overWhole(scene: Scene): string[] {
	const labels = of(scene, "name", "text").flatMap((label) => {
		const share = label.runs?.[2]?.text;
		return share !== undefined && percentIn(share) > 100 ? [label.text] : [];
	});
	const told = stopsOf(scene).flatMap((stop) =>
		stop.items
			.filter(
				(item) => (item.key === "share" || item.key === "source") && percentIn(item.value) > 100,
			)
			.map((item) => `${stop.key}: ${item.label} ${item.value}`),
	);
	return [...labels, ...told];
}

const FSI = "⁨";
const PDI = "⁩";
/** What opens an isolate: left to right, right to left, by its first strong letter. */
const OPENS = new Set(["⁦", "⁧", FSI]);

/**
 * Whether a label sets its name in one isolate that closes before its numbers, as a reader's
 * screen sets it (a closing mark matches the latest isolate still open, and one with none open
 * does nothing), and its numbers stand outside every isolate: so whatever script the name is
 * in, its numbers read as one run, left to right.
 */
function isolatesName(text: string): boolean {
	// Read by code point: the marks that open and close an isolate are each one.
	const chars = Array.from(text);
	if (chars[0] !== FSI) return false;
	let open = 0;
	for (const [i, char] of chars.entries()) {
		if (OPENS.has(char)) open += 1;
		if (char === PDI && open > 0) open -= 1;
		if (open === 0) return !chars.slice(i + 1).some((one) => OPENS.has(one) || one === PDI);
	}
	return false;
}

/** Every label that writes numbers after its name and does not set them apart from it. */
export const unisolated = (scene: Scene): string[] =>
	of(scene, "name", "text").flatMap((label) =>
		(label.runs?.length ?? 0) > 1 && !isolatesName(label.text) ? [JSON.stringify(label.text)] : [],
	);

/** The list of a summary's sentence that names the nodes known only in part, up to the next sentence. */
const IN_PART = /(?:^|\. )Known only in part: (?<list>.*?)(?:\.$|\. [A-Z])/u;

/**
 * Every way a flow's summary fails to say each node known only in part (one with a drawn path
 * that a link with no value enters or leaves) as at least its value once: a node said so that
 * is not one, one said twice, or one neither said so where the starts and ends name it nor
 * counted among those known only in part. The flow is read with its nodes named by their keys,
 * so the law reads the names back whatever they are.
 */
export function openUnsaid(summary: string, links: FlowData<Value>["links"]): string[] {
	const drawn = links.filter((link) => (settled(link.value) ?? 0) > 0);
	const keys = new Set(drawn.flatMap((link) => [link.from, link.to]));
	const open = [...openOf({ links }).nodes].filter((key) => keys.has(key));
	const said = [...summary.matchAll(/(?:: |; )(?<key>n\d+\.\d+), at least /gu)].map(
		(match) => match.groups?.key ?? "",
	);
	const list = IN_PART.exec(summary)?.groups?.list ?? "";
	const more = Number(/; and (?<count>\d+) more$/u.exec(list)?.groups?.count ?? 0);
	const unsaid = open.filter((key) => !said.includes(key));
	return [
		...said.filter((key) => !open.includes(key)).map((key) => `says ${key} is known in part`),
		...said.filter((key, i) => said.indexOf(key) !== i).map((key) => `says ${key} twice`),
		...(unsaid.length === more ? [] : [`counts ${String(more)} of ${unsaid.join(", ")}`]),
	];
}

/**
 * Every colour a flow's bars wear but its own that no name on screen names: a colour a node
 * brings (an outcome's, Other's grey, a branch's) is named where some bar wearing it writes its
 * name, cut or whole. A flow that cannot name a colour does not wear it. Its own colour is the
 * flow's, and names nothing.
 */
export function unnamedPaints(scene: Scene, own: string): string[] {
	const named = new Set(of(scene, "name", "text").map((text) => text.key));
	const bars = of(scene, "bar", "rect").map((bar) => ({
		key: bar.key ?? "",
		fill: typeof bar.fill === "string" ? bar.fill : bar.fill.fade,
	}));
	const worn = Map.groupBy(bars, (bar) => bar.fill);
	return [...worn.entries()]
		.filter(([fill, wearing]) => fill !== own && !wearing.some((bar) => named.has(bar.key)))
		.map(([fill, wearing]) => `${fill}: ${wearing.map((bar) => bar.key).join(", ")}`);
}

/** The outcome each of the house's outcome colours stands for, as the law reads a note of it. */
const OUTCOMES: Readonly<Record<string, string>> = {
	"--dd-good": "better outcome",
	"--dd-danger": "worse outcome",
	"--dd-muted": "neutral outcome",
};

/**
 * Every node that wears an outcome's colour whose stop does not say which outcome beside its
 * name: green and red differ by hue alone to many readers, so the words say it too, in the
 * tooltip and the reader's table. A node of its own outcome says it; one that wears it after its
 * sources says it came after one.
 */
export function outcomesUnsaid(scene: Scene): string[] {
	const notes = new Map(stopsOf(scene).map((stop) => [stop.key, stop.note ?? ""]));
	return of(scene, "bar", "rect").flatMap((bar) => {
		const fill = typeof bar.fill === "string" ? bar.fill : bar.fill.fade;
		const owed = OUTCOMES[fill];
		const note = notes.get(bar.key ?? "") ?? "";
		return owed === undefined || note.endsWith(owed) ? [] : [`${String(bar.key)}: "${note}"`];
	});
}

/** The sentence of a flow's summary that names its starts: "Starts: n0.0, 10; n0.1, 4, 29%". */
const STARTS = /Starts: (?<list>.*?)\.(?: [A-Z]|$)/u;

/** A node's key in the flows the laws draw: its layer and its place in it. */
const KEY = /n\d+\.\d+/gu;

/**
 * The keys a flow's summary names as starts that some link given enters, drawn or not: a node
 * anything flows into, a link of zero, below zero or with no value too, is no start. Read from a
 * flow given by its links alone, so each node is named by its key.
 */
export function startsEntered(flow: FlowData<Value>, scene: Scene): string[] {
	const entered = new Set(flow.links.map((link) => link.to));
	const said = STARTS.exec(scene.summary)?.groups?.list ?? "";
	return (said.match(KEY) ?? []).filter((key) => entered.has(key));
}

/** The start of the key of an Other a flow makes of a stage's smallest nodes. */
const OTHER = pairKey("other", "");

/**
 * The labels of a flow's Others written cut: Other's name says how many nodes it holds, so it is
 * written whole, or the label is not written at all; never cut to "Othe…", its count lost.
 */
export const othersCut = (scene: Scene): string[] =>
	of(scene, "name", "text")
		.filter((label) => label.key?.startsWith(OTHER) === true && label.full !== undefined)
		.map((label) => `${label.text}, of ${String(label.full)}`);
