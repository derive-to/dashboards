// Labels at the ends of lines want to sit beside their line's last point; where two lines end
// close together they cannot both. This moves each as little as it can so none overlap. It is
// the least-squares answer, found exactly (pool adjacent violators), not a force simulation: the
// same labels always land in the same places, and a test can say so.

/** A label along one axis: where its centre wants to be, and its size along that axis. */
export type Wanted = { at: number; size: number };

type Block = { sum: number; count: number; from: number };

/**
 * Centres for the labels, in their own order: no two closer than their sizes and `gap` allow,
 * all inside `min`..`max` when they fit there, and each as near where it wants to be as that
 * leaves room for. Labels that want the same place keep the order they were given in.
 */
export function dodge(
	labels: readonly Wanted[],
	bounds: { min: number; max: number; gap: number },
): number[] {
	const order = labels.map((_l, i) => i).toSorted((a, b) => at(labels, a) - at(labels, b) || a - b);
	const sorted = order.map((i) => labels[i] ?? { at: 0, size: 0 });
	const offsets = offsetsOf(sorted, bounds.gap);
	const placed = pooled(sorted.map((l, i) => l.at - (offsets[i] ?? 0))).map(
		(y, i) => y + (offsets[i] ?? 0),
	);
	const inside = clamped(placed, sorted, bounds);
	const result = Array.from({ length: labels.length }, () => 0);
	for (const [rank, index] of order.entries()) result[index] = inside[rank] ?? 0;
	return result;
}

const at = (labels: readonly Wanted[], i: number) => labels[i]?.at ?? 0;

/** Each label's least distance from the first one's centre, with every label touching the last. */
function offsetsOf(sorted: readonly Wanted[], gap: number): number[] {
	const offsets: number[] = [];
	let total = 0;
	for (const [i, label] of sorted.entries()) {
		const before = sorted[i - 1];
		if (before !== undefined) total += (before.size + label.size) / 2 + gap;
		offsets.push(total);
	}
	return offsets;
}

/** The nearest non-decreasing sequence to `targets`: runs that would cross share their mean. */
function pooled(targets: readonly number[]): number[] {
	const blocks: Block[] = [];
	for (const [i, target] of targets.entries()) {
		let block: Block = { sum: target, count: 1, from: i };
		for (
			let last = blocks.at(-1);
			last !== undefined && last.sum / last.count > block.sum / block.count;
			last = blocks.at(-1)
		) {
			blocks.pop();
			block = { sum: last.sum + block.sum, count: last.count + block.count, from: last.from };
		}
		blocks.push(block);
	}
	return blocks.flatMap((b) => Array.from({ length: b.count }, () => b.sum / b.count));
}

/**
 * Pushed inside the bounds: down from the top first, then up from the bottom, each keeping its
 * distance from its neighbour. When the labels cannot all fit, the first ones run past `min`:
 * so a caller asks `roomFor` first, and places no more labels than have room.
 */
function clamped(
	placed: readonly number[],
	sorted: readonly Wanted[],
	bounds: { min: number; max: number; gap: number },
): number[] {
	const out = [...placed];
	const half = (i: number) => (sorted[i]?.size ?? 0) / 2;
	const apart = (i: number) => half(i) + half(i + 1) + bounds.gap;
	for (let i = 0; i < out.length; i++) {
		const floor = i === 0 ? bounds.min + half(0) : (out[i - 1] ?? 0) + apart(i - 1);
		out[i] = Math.max(out[i] ?? 0, floor);
	}
	for (let i = out.length - 1; i >= 0; i--) {
		const ceiling = i === out.length - 1 ? bounds.max - half(i) : (out[i + 1] ?? 0) - apart(i);
		out[i] = Math.min(out[i] ?? 0, ceiling);
	}
	return out;
}

/** How many labels of one size fit between the bounds. */
export function roomFor(size: number, bounds: { min: number; max: number; gap: number }): number {
	return Math.max(0, Math.floor((bounds.max - bounds.min + bounds.gap) / (size + bounds.gap)));
}
