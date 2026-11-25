import { pairKey, type Scene } from "../src/index";
import { of, stopsOf } from "./scene";

// What a pointer is told of a node's share of the nodes it came from, read off the picture: the
// bars it draws and the ribbons between them, never with the chart's own code.

/** Every node upstream of each drawn node, by key, read off the ribbons between the bars. */
function upstreamOf(scene: Scene): Map<string, Set<string>> {
	const keys = of(scene, "bar", "rect").map((bar) => bar.key ?? "");
	const links = new Set(of(scene, "link", "path").map((ribbon) => ribbon.key));
	const sources = (key: string) => keys.filter((from) => links.has(pairKey(from, key)));
	const pass = (before: ReadonlyMap<string, Set<string>>) =>
		new Map(
			keys.map((key) => [
				key,
				new Set(sources(key).flatMap((from) => [from, ...(before.get(from) ?? [])])),
			]),
		);
	// Each pass reaches one stage further back; a flow has fewer stages than bars.
	return keys.reduce((upstream) => pass(upstream), new Map<string, Set<string>>());
}

/**
 * Every node whose share of source breaks "a node's share of the nodes it came from is a share
 * of a true whole": one said where a source of the node is upstream of another of its sources
 * (what reached the later one passed through the earlier, so the two are no whole).
 */
export function sourcesOverlapping(scene: Scene): string[] {
	const upstream = upstreamOf(scene);
	const links = new Set(of(scene, "link", "path").map((ribbon) => ribbon.key));
	return stopsOf(scene).flatMap((stop) => {
		const item = stop.items.find((one) => one.key === "source");
		if (item === undefined || !upstream.has(stop.key)) return [];
		const parents = [...upstream.keys()].filter((from) => links.has(pairKey(from, stop.key)));
		const nested = parents.filter((one) =>
			parents.some((other) => upstream.get(one)?.has(other) === true),
		);
		return nested.map((one) => `${stop.key}: its source ${one} is downstream of another`);
	});
}

/** What a stop tells a pointer of its share of source, as written: the share and the source named. */
const sourceTold = (stop: { items: readonly { key: string; value: string; aside?: string }[] }) => {
	const item = stop.items.find((one) => one.key === "source");
	return item === undefined ? "none" : `${item.value} of ${item.aside ?? ""}`;
};

/**
 * Every node with one source whose share of it is not the share the path into it tells: the
 * same part of the same node, so one number. A node known only to be at least its value says no
 * share of it, and is left out.
 */
export function sourcesDisagreeing(scene: Scene): string[] {
	const stops = new Map(stopsOf(scene).map((stop) => [stop.key, stop]));
	const keys = of(scene, "bar", "rect").map((bar) => bar.key ?? "");
	const links = new Set(of(scene, "link", "path").map((ribbon) => ribbon.key));
	return keys.flatMap((key) => {
		const node = stops.get(key);
		const sources = keys.filter((from) => links.has(pairKey(from, key)));
		const path = stops.get(pairKey(sources[0] ?? "", key));
		const open = node?.items.find((item) => item.key === "value")?.value.startsWith("at least");
		if (node === undefined || path === undefined || sources.length !== 1 || open === true)
			return [];
		const said = { node: sourceTold(node), path: sourceTold(path) };
		return said.node === said.path ? [] : [`${key} says ${said.node}, its path ${said.path}`];
	});
}
