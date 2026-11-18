import { arrowed, type Percent } from "../data/format";
import { keyOf } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { wordsOf } from "../data/words";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, MUTED, SPACE, signPaint, TEXT } from "../theme";
import { type FunnelFlow, type FunnelStep, rateWay, stepText } from "./funnel-data";
import type { FunnelLayout } from "./funnel-layout";
import { rowBar, rowName } from "./row-chart";

// One funnel row's marks: its name, the pale bar of the step before, its bar, its value and its
// share of the first step; and the share that went on, on the line above it. The words drawn
// come from the host's `Words`, so a chart in another language says them in that language.

/** What every row of a funnel is drawn with. */
export type FunnelAt = {
	layout: FunnelLayout;
	flow: FunnelFlow;
	/** The chart's own colour: every bar's. */
	own: Paint;
	measure: Measure;
	percent: Percent;
	/** Whether the rates between the rows are written: every one, or none when one has no room. */
	rates: boolean;
	env: Env;
};

/** A step's colour: every step of a funnel is one thing, counted further along, so all share one. */
export const colorOf = (_step: FunnelStep, at: Pick<FunnelAt, "own">): Paint => at.own;

/** One row: its name, and its bars and words when it has a value. */
export function rowNodes(step: FunnelStep, slot: number, at: FunnelAt): SceneNode[] {
	const name = rowName(step.label, { frame: at.layout.frame, slot, env: at.env, key: keyOf(step) });
	return step.value === null ? [name] : [name, ...barNodes(step, step.value, slot, at)];
}

/**
 * The pale bar of the step before, this step's bar over it, and its words when the numbers have
 * room. The pale bar is the same colour, faint, so the bar on it reads first and what was lost is
 * the pale remainder.
 */
function barNodes(step: FunnelStep, value: number, slot: number, at: FunnelAt): SceneNode[] {
	const { layout } = at;
	const mid = layout.frame.middle(slot);
	const before = at.flow.before[slot] ?? null;
	const bar = (length: number, opacity?: number) =>
		rowBar({
			from: layout.x(0),
			to: layout.x(length),
			mid,
			thick: layout.thick,
			fill: colorOf(step, at),
			key: keyOf(step),
			...(opacity === undefined ? {} : { opacity }),
		});
	return [
		...(before === null ? [] : [{ ...bar(before, MARK.faint), part: "lost" as const }]),
		bar(value),
		// The numbers are written all or none: with no room for the widest, the bars took it back.
		...(layout.numbers
			? labelNodes(value, slot, { ...at, mid, text: stepText(step, at.measure) })
			: []),
	];
}

/** Where a row's words start, whether its share goes with its value, and whether they sit on the pale remainder. */
type WordsPlace = { x: number; share: boolean; onPale: boolean };

/**
 * Where a row's words go: in the pale remainder when they fit there whole, else past it, with
 * the share when both fit and the value alone when only it does; nowhere when not even the
 * value fits. `widths` is how wide the value is alone, and with its share.
 */
function wordsPlace(
	value: number,
	slot: number,
	at: FunnelAt,
	widths: { wide: number; both: number },
): WordsPlace | undefined {
	const { env, layout } = at;
	const end = layout.x(value) + SPACE.value;
	const before = at.flow.before[slot] ?? null;
	const lost = before === null ? 0 : layout.x(before);
	const pale = Math.max(end, lost + SPACE.value);
	// In the remainder, the words end clear of the pale bar's end, so they never straddle it.
	const inside = (width: number) => end + width <= (pale === end ? env.width : lost - SPACE.value);
	const past = (width: number) => pale + width <= env.width;
	const onPale = pale !== end;
	return [
		{ x: end, share: true, onPale, ok: inside(widths.both) },
		{ x: pale, share: true, onPale: false, ok: past(widths.both) },
		{ x: end, share: false, onPale, ok: inside(widths.wide) },
		{ x: pale, share: false, onPale: false, ok: past(widths.wide) },
	].find((place) => place.ok);
}

/**
 * The value past the bar's end, then its share of the first step (from the third step on). Both
 * sit in the pale remainder when they fit there whole, else past it; the share is left out when
 * it fits nowhere.
 * Both are in ink on the pale remainder; past it the share is a tick's grey.
 */
function labelNodes(
	value: number,
	slot: number,
	at: FunnelAt & { mid: number; text: string },
): SceneNode[] {
	const { env, text } = at;
	const wide = env.measure(text, TEXT.value);
	const share = at.flow.share[slot] ?? null;
	// The first step is all of them, and the second's share of all is the rate written just over
	// it: the share is said from the third step on, where it is a number of its own.
	const ofAll = share === null || slot <= 1 ? "" : wordsOf(env).funnel.ofAll(at.percent(share));
	const both = ofAll === "" ? wide : wide + SPACE.value + env.measure(ofAll, TEXT.tick);
	const place = wordsPlace(value, slot, at, { wide, both });
	if (place === undefined) return [];
	const line = { kind: "text" as const, y: at.mid, baseline: "middle" as const };
	const node: SceneNode = { ...line, part: "value", x: place.x, text, ...TEXT.value };
	if (!place.share || ofAll === "") return [node];
	const x = place.x + wide + SPACE.value;
	// On the pale remainder grey text is too faint to read, so the share is in ink there, as the
	// value beside it is; past the pale bar it is on the page, and grey as a lesser word.
	const font = place.onPale ? { ...TEXT.tick, fill: TEXT.value.fill } : TEXT.tick;
	return [node, { ...line, part: "share", x, text: ofAll, ...font }];
}

/**
 * How the step that lost the most is set when its words say so. It is a drop, so it is coloured
 * as a change down by the measure's better way and set with a value's weight; a measure that
 * says no way is better leaves it in the tick's style, and the words alone say it.
 */
function leakFont(measure: Measure) {
	if (measure.better === undefined) return TEXT.tick;
	return { ...TEXT.tick, fill: signPaint(-1, measure, MUTED), weight: TEXT.value.weight };
}

/** A rate's plain words: its arrow, the way the number went, and the share that went on. */
const rateWords = (rate: number, at: Pick<FunnelAt, "percent" | "env">) =>
	arrowed(rateWay(rate, at.percent), wordsOf(at.env).funnel.continues(at.percent(rate)));

/** Where the words between two rows start (off the zero line by the room a number keeps from its bar), and the room they have. */
function rateRoom(at: Pick<FunnelAt, "layout" | "env">) {
	const x = at.layout.reach.from + SPACE.value;
	return { x, room: at.env.width - x };
}

/**
 * Whether the rates between the rows drawn are written: every one, or none. They are written
 * when the gaps between the bars hold words and the widest rate fits across: a rate left out
 * beside others would read as a rate that is not known.
 */
export function ratesWritten(at: Omit<FunnelAt, "rates">): boolean {
	if (!at.layout.talks) return false;
	const { room } = rateRoom(at);
	return at.layout.kept.every((_step, slot) => {
		const rate = at.flow.rate[slot] ?? null;
		return rate === null || at.env.measure(rateWords(rate, at), TEXT.tick) <= room;
	});
}

/**
 * The share that went on from the step before, on the line between two rows, its arrow the way
 * the number went. The step that lost the most is coloured only when the words that say so fit:
 * with no room for them it is written like any other step, since colour alone would say nothing.
 */
export function rateNodes(slot: number, at: FunnelAt): SceneNode[] {
	const rate = at.flow.rate[slot] ?? null;
	if (rate === null || !at.rates) return [];
	const plain = rateWords(rate, at);
	const { x, room } = rateRoom(at);
	const told = {
		text: `${plain} · ${wordsOf(at.env).funnel.largestDrop}`,
		font: leakFont(at.measure),
		part: "leak" as const,
	};
	const quiet = { text: plain, font: TEXT.tick, part: "rate" as const };
	const tries = at.flow.leak === slot ? [told, quiet] : [quiet];
	const fitting = tries.find((t) => at.env.measure(t.text, t.font) <= room);
	if (fitting === undefined) return [];
	const { frame } = at.layout;
	return [
		{
			kind: "text",
			part: fitting.part,
			x,
			y: frame.top + slot * frame.rowHeight,
			text: fitting.text,
			...fitting.font,
			baseline: "middle",
		},
	];
}
