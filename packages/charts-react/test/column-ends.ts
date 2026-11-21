import { pairKey, type Scene } from "@derive-to/dashboards-charts";

// How far a column reaches, read against the axis's own written numbers: the scale the ticks
// fit, never the chart's. For the column laws, and for a scratch check that they can fail.

/** What a short number's last letter multiplies it by ("5000T"). */
const SHORT: Readonly<Record<string, number>> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/**
 * Half a pixel: a column with a value is drawn at least that tall (the charts' least mark), so
 * one whose value is a sliver of the axis may end that far from it.
 */
const LEAST = 0.5;

/** A number as the axis or a tooltip writes it, a short one's letter read ("5000T"). */
function numberOf(text: string) {
	const plain = text.replaceAll(",", "");
	const times = SHORT[plain.slice(-1)];
	return times === undefined ? Number(plain) : Number(plain.slice(0, -1)) * times;
}

/** The value axis's written ticks, bottom first: their text, number and height. */
export const valueTicks = (scene: Scene | undefined) =>
	(scene?.nodes ?? []).flatMap((node) =>
		node.kind === "text" && node.part === "tick" && node.anchor === "end"
			? [{ text: node.text, value: numberOf(node.text), y: node.y }]
			: [],
	);

/** The pixel height of a value, fitted from the value axis's first and last written ticks. */
function axisOf(scene: Scene) {
	const ticks = valueTicks(scene);
	const [low, high] = [ticks.at(0), ticks.at(-1)];
	if (low === undefined || high === undefined || low.value === high.value) return;
	const per = (high.y - low.y) / (high.value - low.value);
	return (value: number) => low.y + (value - low.value) * per;
}

/** Each value a stop says, by its column's key: a series' key, then the stop's. */
function valuesOf(scene: Scene) {
	const pairs = (scene.hover?.stops ?? []).flatMap((stop) =>
		stop.items.map((item) => [pairKey(item.key, stop.key), numberOf(item.value)] as const),
	);
	return new Map(pairs);
}

/**
 * Each column whose end away from zero is not where the axis puts its own value, and each column
 * whose value or axis cannot be read: a law owes what the data owes, never what was drawn.
 */
export function offValue(scene: Scene) {
	const at = axisOf(scene);
	const values = valuesOf(scene);
	return scene.nodes.flatMap((node) => {
		if (node.kind !== "rect" || node.part !== "bar") return [];
		const value = values.get(node.key ?? "");
		const end = value === undefined || value >= 0 ? node.y : node.y + node.height;
		const want = value === undefined || at === undefined ? undefined : at(value);
		return want !== undefined && Math.abs(end - want) <= LEAST + 1e-9
			? []
			: [{ key: node.key, end, want }];
	});
}
