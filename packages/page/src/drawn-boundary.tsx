import { Component, type ReactNode } from "react";

// What a chart element does when what draws its answer throws: an answer script edited by hand
// into something a tile cannot read. It shows `instead` in the chart's place and tells the
// element, which keeps the fallback in view; every other chart on the page goes on. React
// catches a throw only in a class that says what it shows instead.

type Props = {
	children: ReactNode;
	/** What a reader sees in place of a chart that threw. */
	instead: ReactNode;
	/** Told once it has caught a throw. */
	onThrow: () => void;
};

/** A chart's drawing, which shows `instead` in place of one that threw. */
export class DrawnBoundary extends Component<Props, { threw: boolean }> {
	override state = { threw: false };

	static getDerivedStateFromError(): { threw: boolean } {
		return { threw: true };
	}

	override componentDidCatch(): void {
		this.props.onThrow();
	}

	override render(): ReactNode {
		return this.state.threw ? this.props.instead : this.props.children;
	}
}
