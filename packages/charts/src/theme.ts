import type { Series } from "./data/types";
import type { Paint } from "./scene/types";

// Marks name tokens, never colours: the page's stylesheet says what `--dd-ink` is, so one scene
// is right in a light and a dark theme, and a host restyles a chart with CSS alone. A picture
// that must stand alone (a file, an email) is rendered with a theme that resolves each token.

export const INK: Paint = "--dd-ink";
export const MUTED: Paint = "--dd-muted";
export const RULE: Paint = "--dd-line";
export const SURFACE: Paint = "--dd-surface";
export const OTHER: Paint = "--dd-other";
export const GOOD: Paint = "--dd-good";
export const BAD: Paint = "--dd-danger";

/** The palette's colours, `--dd-series-1` to `--dd-series-6`. */
export const PALETTE = 6;

/** Text sizes, in pixels. */
export const TYPE = { tick: 11, label: 12, value: 12, title: 15, subtitle: 12.5, source: 11 };

/** The palette's colour at a place. */
export const seriesPaint = (place: number): Paint => `--dd-series-${String(placeOf(place) + 1)}`;

/** A slot's place in the palette: whole, and from zero up, whatever number the slot is. */
const placeOf = (slot: number) => ((Math.trunc(slot) % PALETTE) + PALETTE) % PALETTE;

/**
 * Each series' colour, in the series' order: its own, else Other's quiet grey, else the
 * palette's at its slot. A series with no slot, or whose slot another series of this chart
 * already holds, takes the first place still free, so two series of one chart share a colour
 * only past the palette's six.
 */
export function paintsOf(series: readonly Series[]): Paint[] {
	const taken = new Set<number>();
	// First the series whose slot is free take it; then the rest take what is left.
	const held = series.map((s) => (wantsSlot(s) ? claimed(s.slot ?? 0, taken) : null));
	return series.map((s, i) => {
		if (s.color !== undefined) return s.color;
		if (s.other === true) return OTHER;
		return seriesPaint(held[i] ?? firstFree(taken));
	});
}

const wantsSlot = (s: Series) => s.color === undefined && s.other !== true && s.slot !== undefined;

/** A slot's place in the palette when no series holds it yet, which this one then does. */
function claimed(slot: number, taken: Set<number>): number | null {
	const place = placeOf(slot);
	if (taken.has(place)) return null;
	taken.add(place);
	return place;
}

/** The first place of the palette no series holds, which it then holds; past six, places repeat. */
function firstFree(taken: Set<number>): number {
	for (let place = 0; place < PALETTE; place++) {
		if (!taken.has(place)) {
			taken.add(place);
			return place;
		}
	}
	return taken.size;
}

/** The library's own themes: every token a scene names, as a colour. */
export const THEMES = {
	light: {
		"--dd-surface": "#ffffff",
		"--dd-ink": "#18181b",
		"--dd-muted": "#71717a",
		"--dd-line": "#e4e4e7",
		"--dd-other": "#a1a1aa",
		"--dd-accent": "#2563eb",
		"--dd-good": "#15803d",
		"--dd-danger": "#b91c1c",
		"--dd-series-1": "#2a78d6",
		"--dd-series-2": "#eb6834",
		"--dd-series-3": "#1baf7a",
		"--dd-series-4": "#eda100",
		"--dd-series-5": "#e87ba4",
		"--dd-series-6": "#008300",
	},
	dark: {
		"--dd-surface": "#18181b",
		"--dd-ink": "#fafafa",
		"--dd-muted": "#a1a1aa",
		"--dd-line": "#27272a",
		"--dd-other": "#71717a",
		"--dd-accent": "#60a5fa",
		"--dd-good": "#4ade80",
		"--dd-danger": "#f87171",
		"--dd-series-1": "#3987e5",
		"--dd-series-2": "#d95926",
		"--dd-series-3": "#199e70",
		"--dd-series-4": "#c98500",
		"--dd-series-5": "#d55181",
		"--dd-series-6": "#3fa53f",
	},
} as const satisfies Record<string, Readonly<Record<string, string>>>;
