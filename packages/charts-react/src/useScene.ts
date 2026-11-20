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
type Drawing = Pick<ChartProps, "draw" | "measure" | "locale" | "words">;

/** The scene for a size, none for no size; made again only when the size, `draw` or how text is read changes. */
function useDrawn(props: Drawing, size: Size | undefined) {
	const { draw, measure = tableMeasure, locale, words } = props;
	const width = size?.width;
	const height = size?.height;
	return useMemo(
		() =>
			width === undefined || height === undefined
				? undefined
				: draw({
						width,
						height,
						measure,
						...(locale === undefined ? {} : { locale }),
						...(words === undefined ? {} : { words }),
					}),
		[draw, width, height, measure, locale, words],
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

/**
 * A chart's scene for the size its stage is measured at, and the scene whose words it says: its
 * own, or before its box is measured, on a server and over a server's markup, one laid out only
 * to be read.
 */
export function useScenes(props: ChartProps, stage: Boxed<HTMLElement>) {
	const size = useSize(stage, { width: props.width, height: props.height });
	const collapsed = size !== undefined && (size.width <= 0 || size.height <= 0);
	const scene = useDrawn(props, collapsed ? undefined : size);
	const served = useServerMarkup();
	// A chart told to fit its picture reads the height to ask for off a scene, so it lays one
	// out to be read before its box is measured wherever it is mounted.
	const unread = scene === undefined && (served || collapsed || props.fit === true);
	const width = positiveOr(props.width, USUAL.width);
	const height = positiveOr(props.height, USUAL.height);
	const read = useDrawn(props, unread ? { width, height } : undefined);
	return { scene, said: scene ?? read };
}

/** The picture as SVG text, its ids named under this chart's own, so two never share one. */
export function usePicture(scene: Scene | undefined, markKeys: boolean): string {
	const id = `dd${useId().replaceAll(/[^\w-]/gu, "")}`;
	return useMemo(
		() => (scene === undefined ? "" : renderSvg(scene, { id, markKeys })),
		[scene, id, markKeys],
	);
}
