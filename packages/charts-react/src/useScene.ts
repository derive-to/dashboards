import { renderSvg, type Scene, tableMeasure } from "@derive-to/dashboards-charts";
import { useId, useMemo, useState, useSyncExternalStore } from "react";
import type { ChartProps } from "./Chart";
import type { Boxed } from "./pointer";
import { type Size, useSize } from "./useSize";

// The scene a chart shows, and the words it says before it has one. A scene is laid out for a
// size, so a chart whose box is still to be measured has no picture. On a server that is all
// there ever is, yet what a chart says (its summary, its table) barely turns on its size. So a
// server writes the words of a scene laid out for the size it was given, and a usual tile's
// room for what it was not, and draws no picture of it: a picture of the wrong width would jump
// when the right one came. A browser that takes over that markup writes the same words until
// its box is measured, as it must to match; one that mounts with no server markup has nothing
// to match. When the browser measures a collapsed box, its words still use a usual tile’s size.

/** What a scene is drawn from: the chart's `draw`, and how its text is measured and worded. */
type Drawing = Pick<ChartProps, "draw" | "measure" | "locale" | "percentPlaces" | "words">;

/** A size to lay a scene out for, or to ask only how tall the picture would be (`Env.sizing`). */
type Room = Size & { sizing?: true };

/** The scene for a size, none for no size; made again only when the size, `draw` or how text is read changes. */
function useDrawn(props: Drawing, room: Room | undefined) {
	const { draw, measure = tableMeasure, locale, percentPlaces, words } = props;
	const width = room?.width;
	const height = room?.height;
	const sizing = room?.sizing === true;
	return useMemo(
		() =>
			width === undefined || height === undefined
				? undefined
				: draw({
						width,
						height,
						measure,
						...(locale === undefined ? {} : { locale }),
						...(percentPlaces === undefined ? {} : { percentPlaces }),
						...(words === undefined ? {} : { words }),
						...(sizing ? { sizing } : {}),
					}),
		[draw, width, height, measure, locale, percentPlaces, words, sizing],
	);
}

/** The room a chart's words are written for where its box is not measured yet: a usual tile's. */
const USUAL: Size = { width: 640, height: 360 };

/** Nothing to listen to, and so nothing to stop listening to: where a chart was first rendered never changes. */
const unheard = (): void => {};
const never = () => unheard;
const inBrowser = () => false;
const onServer = () => true;

/**
 * Whether this chart was first rendered on a server, or in a browser over a server's markup,
 * which must match it. React says so by which snapshot it reads; kept as it was first read.
 */
function useServerMarkup() {
	const now = useSyncExternalStore(never, inBrowser, onServer);
	const [first] = useState(now);
	return first;
}

const positiveOr = (value: number | undefined, fallback: number) =>
	value !== undefined && value > 0 ? value : fallback;

/** The room a chart is laid out for before its box is measured: the size given, a usual tile's for what was not. */
const roomOf = (props: ChartProps): Size => ({
	width: positiveOr(props.width, USUAL.width),
	height: positiveOr(props.height, USUAL.height),
});

/** Whether a box was measured to have no room: a chart in a hidden tab. */
const isCollapsed = (size: Size | undefined) =>
	size !== undefined && (size.width <= 0 || size.height <= 0);

/**
 * The height a chart told to fit asks for before it has a scene to read it off: its kind is
 * asked only how tall it would be (`Env.sizing`), which lays no row out.
 */
function useAsked(props: ChartProps, said: Scene | undefined) {
	const unsized = props.fit === true && said === undefined;
	const sized = useDrawn(props, unsized ? { ...roomOf(props), sizing: true } : undefined);
	return (said ?? sized)?.natural;
}

/**
 * A chart's scene for the size its stage is measured at; the scene whose words it says: its
 * own, or before its box is measured, on a server and over a server's markup, one laid out only
 * to be read; and the height its picture asks for (`Scene.natural`), when its kind says one.
 *
 * A chart told to fit is as tall as its picture asks from its first paint, so the page does not
 * jump when the picture comes. Mounted in a browser, it has no scene to read that height off
 * before its box is measured, so it asks its kind for the height alone. Its stage is then that
 * tall when it is measured, and the one scene laid out is the one drawn.
 */
export function useScenes(props: ChartProps, stage: Boxed<HTMLElement>) {
	const size = useSize(stage, { width: props.width, height: props.height });
	const collapsed = isCollapsed(size);
	const scene = useDrawn(props, collapsed ? undefined : size);
	const served = useServerMarkup();
	const unread = scene === undefined && (served || collapsed);
	const read = useDrawn(props, unread ? roomOf(props) : undefined);
	const said = scene ?? read;
	return { scene, said, asked: useAsked(props, said) };
}

/** The picture as SVG text, its ids named under this chart's own, so two never share one. */
export function usePicture(scene: Scene | undefined, markKeys: boolean): string {
	const id = `dd${useId().replaceAll(/[^\w-]/gu, "")}`;
	return useMemo(
		() => (scene === undefined ? "" : renderSvg(scene, { id, markKeys })),
		[scene, id, markKeys],
	);
}
