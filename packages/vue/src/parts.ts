import type {
	DashboardListProps,
	DashboardProps,
	DashboardsProviderProps,
	ExploreProps,
	TileError,
} from "@derive-to/dashboards-react";

// What the Vue side and the React side say to each other. Types only: the Vue side reads this
// file and never the React one, so React is loaded when a dashboard is first shown and not
// with the page.

/**
 * What the Vue provider is given: the React provider's own props, and a way to follow the
 * links the library draws through the app's own router. Its `onError` is the provider's own
 * (`@error`), which the island hands React's, so it hears of a tile's renderer that threw too.
 */
export type Settings = Omit<DashboardsProviderProps, "children" | "onError"> & {
	/**
	 * Opens a link to a page of this app (a drill item's page, a list tile's row), as a router
	 * does: `(href) => router.push(href)`. A plain left click on such a link calls it in place
	 * of a page load; a link to another origin, and a click with Cmd, Ctrl, Shift or Alt, are
	 * left to the browser. `link` takes its place when both are given.
	 */
	navigate?: (href: string) => void;
};

/** The tile a renderer threw in: the widget's id and kind, and React's component stack. */
export type TileAt = Omit<TileError, "error">;

/**
 * What the provider's `@error` hears: what was thrown, and, when a tile's renderer threw it,
 * which tile (`TileAt`); none for a part that threw or React that could not be loaded.
 */
export type Told = (error: unknown, tile?: TileAt) => void;

/** What every part carries, whatever it draws. */
type Placed = {
	/** Its Vue component's own, unlike any other's under the provider. */
	key: string;
	/** The element React draws it in. */
	at: HTMLElement;
	/** Which try this is: a part that failed is drawn afresh under the next number. */
	attempt: number;
	/** React has drawn it. */
	onDrawn: () => void;
	/** It threw while React drew it. */
	onFailed: (error: unknown) => void;
};

/** What a Vue component asks React to draw, with the props React takes for it. */
export type Shown =
	| { kind: "dashboard"; props: DashboardProps }
	| { kind: "list"; props: DashboardListProps }
	| { kind: "explore"; props: ExploreProps };

/** One Vue component's part of the island: what React draws, and where. */
export type Part = Placed & Shown;

/** The React side once loaded: one root, which draws every part of a provider. */
export type Stage = {
	draw: (settings: Settings, parts: readonly Part[]) => void;
	close: () => void;
};

/**
 * Loads the React side: React, the dashboards and their charts, in a chunk of their own. What
 * it answers opens the stage, given where to tell of a part that threw while it was drawn.
 */
export type Load = () => Promise<(onError: Told) => Stage>;
