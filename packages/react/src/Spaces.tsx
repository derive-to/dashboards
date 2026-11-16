import {
	closeGapsCommands,
	GRID_COLUMNS,
	type LayoutItem,
	layoutGaps,
	type Tab,
} from "@derive-to/dashboards-core";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import type { Ghost } from "./marks";
import { type Box, overlaps, placeOf, useBringIntoView } from "./place";

/** Pull tiles left: the moves that close every side gap on the tab, as one edit. */
function PullLeft({ tab, edit }: { tab: Tab; edit: DraftEditor }) {
	const { messages } = useDashboards();
	const close = () => {
		void edit.apply(closeGapsCommands(tab));
	};
	return (
		<button type="button" className="dd-button dd-quiet" disabled={edit.busy} onClick={close}>
			{messages.pullLeft}
		</button>
	);
}

/** A removed widget, hatched until the draft is published or the removal undone. */
function GhostCell(props: {
	ghost: Ghost;
	at: Box;
	lit: boolean;
	/** It covers a side gap: Pull tiles left is on it. */
	pull: boolean;
	tab: Tab;
	edit: DraftEditor;
}) {
	const { messages } = useDashboards();
	const ref = useBringIntoView(props.lit);
	return (
		<div ref={ref} className="dd-ghost" data-lit={props.lit} style={placeOf(props.at)}>
			<span className="dd-ghost-title">{props.ghost.title}</span>
			<span className="dd-mark">{messages.marks.removed}</span>
			{props.pull ? <PullLeft tab={props.tab} edit={props.edit} /> : null}
		</div>
	);
}

/**
 * Where each removed widget is drawn: where it was while nothing has taken that place; else in
 * rows under the tab's tiles, left to right, so a removal stays in sight until publish even
 * when a tile slid into its place.
 */
export function ghostPlaces(
	layout: readonly LayoutItem[],
	ghosts: readonly Ghost[],
): { ghost: Ghost; at: Box; inPlace: boolean }[] {
	const inPlace = (g: Ghost) => !layout.some((i) => overlaps(i, g.place.at));
	const free = ghosts.filter((g) => inPlace(g));
	const bottom = Math.max(0, ...[...layout, ...free.map((g) => g.place.at)].map((b) => b.y + b.h));
	let x = 0;
	let y = bottom;
	let row = 0;
	const below = ghosts
		.filter((g) => !inPlace(g))
		.map((ghost) => {
			const { w, h } = ghost.place.at;
			if (x + w > GRID_COLUMNS) [x, y, row] = [0, y + row, 0];
			const at = { x, y, w, h };
			[x, row] = [x + w, Math.max(row, h)];
			return { ghost, at, inPlace: false };
		});
	return [...free.map((ghost) => ({ ghost, at: ghost.place.at, inPlace: true })), ...below];
}

/**
 * The removed widgets, and the side gaps that no removed widget covers. While the canvas cannot
 * be arranged (a review is open), the gaps show without their action.
 */
export function Spaces(props: {
	tab: Tab;
	edit: DraftEditor;
	ghosts: readonly Ghost[];
	highlight: string | undefined;
	arrangeable: boolean;
}) {
	const { tab, edit, arrangeable } = props;
	const gaps = layoutGaps(tab.layout);
	const placed = ghostPlaces(tab.layout, props.ghosts);
	const covered = (g: Box) => placed.some((p) => p.inPlace && overlaps(g, p.at));
	return (
		<>
			{placed.map(({ ghost, at, inPlace }) => (
				<GhostCell
					key={`${ghost.widget}-ghost`}
					ghost={ghost}
					at={at}
					lit={props.highlight === ghost.widget}
					pull={arrangeable && inPlace && gaps.some((g) => overlaps(g, at))}
					tab={tab}
					edit={edit}
				/>
			))}
			{gaps
				.filter((g) => !covered(g))
				.map((gap) => (
					<div key={`${gap.widget}-gap`} className="dd-gap" style={placeOf(gap)}>
						{arrangeable ? <PullLeft tab={tab} edit={edit} /> : null}
					</div>
				))}
		</>
	);
}

/**
 * The outline where a dragged tile will land, and where one moved by the keyboard is now, said
 * to a screen reader (`arrange` writes it).
 */
export function Drop({ at }: { at: LayoutItem | undefined }) {
	return (
		<>
			<span className="dd-placed dd-sr" role="status" />
			{at === undefined ? null : <div className="dd-drop" aria-hidden="true" style={placeOf(at)} />}
		</>
	);
}
