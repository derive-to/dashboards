import { Component, type ErrorInfo, type ReactNode } from "react";
import { Refused } from "./TileState";

// What a tile does when what draws its answer throws: a host's renderer refusing an answer of a
// shape it does not draw, or failing for a reason of its own. The tile says it could not be
// drawn, in the dashboard's own words (`messages.tileFailed`), in its own error state, the one a
// refused query shows; every other tile, and the dashboard, go on. The error's own words are a
// developer's (a chart's refusal of its input too), so they go where a developer looks: the
// host's `onError`, with the tile it threw in, and the console, where React logs what a
// boundary caught. It tries again
// once what it draws changes (its answer, its renderer), and not before, so an answer that fails
// is not drawn again on every render. React catches a throw only in a class that says what it
// shows instead.

/**
 * What a tile's renderer threw, and the tile it threw in, for a host's error log: on a dashboard
 * of a dozen tiles, which one failed, which renderer drew it, and where in the tree it threw.
 */
export type TileError = {
	/** What was thrown: a `ChartInputError` when a chart or a reader refused its input. */
	error: unknown;
	/** The widget the tile draws, by its id in the dashboard's document ("preview" in the builder). */
	widgetId: string;
	/** The widget's kind: the renderer that threw. */
	kind: string;
	/** Where in React's tree it threw, as React writes it; none when React gives none. */
	componentStack: string | undefined;
};

type Props = {
	children: ReactNode;
	/** What the body draws: a change to any of them (by identity) tries it again. */
	of: readonly unknown[];
	/** What a viewer reads in place of a body that threw: the dashboard's words for it. */
	said: string;
	/** The tile it draws, named to `told` with what it caught. */
	tile: Pick<TileError, "widgetId" | "kind">;
	/** Told of what it caught, for the host's own error log (the provider's `onError`). */
	told?: ((failed: TileError) => void) | undefined;
};

/** What it caught, for what it drew; nothing caught while it draws. */
type State = { caught: { error: unknown } | undefined; of: readonly unknown[] };

/** Whether two lists hold the same things, in order, by identity. */
const same = (a: readonly unknown[], b: readonly unknown[]) =>
	a.length === b.length && a.every((one, i) => Object.is(one, b[i]));

/** A tile's body, which shows the tile's error state in place of a body that threw. */
export class TileBoundary extends Component<Props, State> {
	override state: State = { caught: undefined, of: this.props.of };

	static getDerivedStateFromError(error: unknown): Partial<State> {
		return { caught: { error } };
	}

	/** What it draws changed: what it caught was of what it drew before, so it tries again. */
	static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
		return same(props.of, state.of) ? null : { caught: undefined, of: props.of };
	}

	override componentDidCatch(error: unknown, info: ErrorInfo): void {
		const { widgetId, kind } = this.props.tile;
		this.props.told?.({ error, widgetId, kind, componentStack: info.componentStack ?? undefined });
	}

	override render(): ReactNode {
		const { caught } = this.state;
		return caught === undefined ? this.props.children : <Refused message={this.props.said} />;
	}
}
