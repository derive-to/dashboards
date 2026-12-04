import { CONTEXT_MOST_DEPTH } from "@derive-to/dashboards-core";
import type { MotionMode } from "@derive-to/dashboards-react";
import {
	defineComponent,
	type InjectionKey,
	inject,
	onUnmounted,
	provide,
	toRaw,
	watchEffect,
} from "vue";
import { createIsland, type Island } from "./island";
import type { Load, Settings, Told } from "./parts";
import { given, prop, settingsProps } from "./props";
import { type Words, wordsOf } from "./words";

/** What a provider hands the components under it: its island, and the words they show themselves. */
type Provided = { island: Island; words: () => Words; motionMode: () => MotionMode };

const PROVIDED: InjectionKey<Provided> = Symbol("derive-dashboards");

/** The provider a component sits under; without one there is no client to read with. */
export function useProvided(): Provided {
	const provided = inject(PROVIDED, null);
	if (provided === null) throw new Error('Wrap the dashboard in <DashboardsProvider :client="…">.');
	return provided;
}

/**
 * A value copied through Vue's reactive proxy, every list and plain object of it, so reading it
 * tracks each field. What is not a list or a plain object is kept as it is, and so is what lies
 * deeper than a context may (one that holds itself, say): React's side refuses what is not JSON,
 * and nothing is coerced here.
 */
function copied(value: unknown, depth = 0): unknown {
	if (depth > CONTEXT_MOST_DEPTH) return toRaw(value);
	if (Array.isArray(value)) return value.map((item) => copied(item, depth + 1));
	if (typeof value !== "object" || value === null) return value;
	const proto: unknown = Object.getPrototypeOf(toRaw(value));
	if (proto !== Object.prototype && proto !== null) return toRaw(value);
	return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copied(v, depth + 1)]));
}

/**
 * A provider whose React side arrives by `load`. The package's own asks for its chunk; a test
 * passes one that fails, or one that never answers.
 */
export function providerWith(load: Load) {
	return defineComponent({
		name: "DashboardsProvider",
		props: {
			...settingsProps,
			/**
			 * React could not be loaded (the page is behind a deploy, the network dropped), a part
			 * threw while it was drawn, or a tile's renderer threw. The part says so in its place and
			 * offers to try again, and a tile in its own error state; this is for the host's own error
			 * log: what was thrown, and, for a tile, which (`TileAt`: the widget's id and kind, and
			 * React's component stack).
			 */
			onError: prop<Told>(Function),
		},
		setup(props, { slots }) {
			const read = (): Settings => {
				const { onError: _told, context: _context, ...settings } = given(props);
				// Read the fields through Vue's proxy so changing a single timing redraws the island.
				const motion = props.motion;
				const withMotion =
					typeof motion === "object" ? { ...settings, motion: { ...motion } } : settings;
				// The context is copied through the proxy, so a change deep inside a `reactive()` one
				// is seen, and React compares the copy by value.
				return props.context === undefined
					? withMotion
					: { ...withMotion, context: copied(props.context) };
			};
			let settings = read();
			const island = createIsland({
				load,
				settings: () => settings,
				onError: (error, tile) => props.onError?.(error, tile),
			});
			// Any setting the host changes is read again, and every part drawn with it.
			watchEffect(() => {
				settings = read();
				island.redraw();
			});
			provide(PROVIDED, {
				island,
				words: () => wordsOf(props.messages),
				motionMode: () => {
					const selected = typeof props.motion === "string" ? props.motion : props.motion?.mode;
					return selected === "off" || selected === "fast" ? selected : "normal";
				},
			});
			onUnmounted(island.close);
			return () => slots.default?.();
		},
	});
}

/**
 * The client, the words and the look every dashboard under it shares, as the React provider
 * takes them, and `navigate` for the links the library draws. It draws nothing of its own: the
 * page under it is the app's. React is loaded when the first dashboard or list under it is
 * shown, and they share one cache: a dashboard published is fresh in the list beside it.
 */
export const DashboardsProvider = providerWith(
	async () => (await import("./react/stage")).openStage,
);
