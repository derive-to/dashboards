import { Component, type ReactNode } from "react";
import { Refused } from "./TileState";

// What a tile does when what draws its answer throws: a host's renderer refusing an answer of a
// shape it does not draw, or failing for a reason of its own. The tile says so in its own error
// state, the one a refused query shows, in the error's own words; every other tile, and the
// dashboard, go on. It tries again once what it draws changes (its answer, its renderer), and
// not before, so an answer that fails is not drawn again on every render; the host's `onError`
// is told. React catches a throw only in a class that says what it shows instead.

type Props = {
	children: ReactNode;
	/** What the body draws: a change to any of them (by identity) tries it again. */
	of: readonly unknown[];
	/** Told of what it caught, for the host's own error log (the provider's `onError`). */
	told?: ((error: unknown) => void) | undefined;
};

/** What it caught, for what it drew; nothing caught while it draws. */
type State = { caught: { error: unknown } | undefined; of: readonly unknown[] };

/** An error's words: its message, else what was thrown, as text. */
const wordsOf = (error: unknown) =>
	error instanceof Error && error.message !== "" ? error.message : String(error);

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

	override componentDidCatch(error: unknown): void {
		this.props.told?.(error);
	}

	override render(): ReactNode {
		const { caught } = this.state;
		return caught === undefined ? this.props.children : <Refused message={wordsOf(caught.error)} />;
	}
}
