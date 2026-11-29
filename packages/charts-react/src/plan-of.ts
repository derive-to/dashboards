import { displayOf } from "@derive-to/dashboards-core";
import { type Drawn, type TileRendererProps, toSeries } from "@derive-to/dashboards-react";
import type { From } from "./from-answer";
import type { Kind, Plan } from "./plan-parts";

// What every kind's plan starts from: the answer read into series, and how its cells are
// written. Each kind (`kinds/*.tsx`) then plans its own picture, importing only its own chart:
// no one module dispatches over every kind, so a host that draws lines bundles no funnel.

/** How a kind plans its chart from what the answer draws. */
export type Planner = (props: TileRendererProps) => Plan | undefined;

/**
 * A kind's planner, from how it plans the answer's series. A widget's own colours are read once,
 * by series label, as the dashboards' other tiles read them; a heatmap and a funnel have none.
 */
export const planner =
	(kind: Kind, plan: (props: TileRendererProps, drawn: Drawn, from: From) => Plan | undefined) =>
	(props: TileRendererProps): Plan | undefined => {
		const drawn = toSeries(props.answer, props, props.slots);
		const colors =
			kind === "heatmap" ||
			kind === "funnel" ||
			kind === "parts" ||
			kind === "density" ||
			kind === "scatter" ||
			kind === "slope" ||
			kind === "interval" ||
			kind === "calendar"
				? undefined
				: displayOf(kind, props.widget.display).colors;
		return plan(props, drawn, { answer: props.answer, format: props, colors });
	};
