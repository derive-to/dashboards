/** The words of Explore and of a tile's Explore action. Part of `Messages`. */
export type ExploreMessages = {
	/** A tile's action that opens the chart in Explore, and its name for a screen reader. */
	explore: string;
	exploreTile: (title: string) => string;
	/** Explore's page, for a screen reader: "Explore". */
	explorePage: string;
	/** The header's actions. */
	exploreAdd: string;
	exploreCopyLink: string;
	exploreStartOver: string;
	exploreSaveToTile: string;
	/** While Save to tile writes. */
	exploreSaving: string;
	/** What came from the dashboard and did not come along: "Not carried over: Region filter." */
	notCarried: (names: readonly string[]) => string;
	/** A filter by its label in that line: "Region filter". */
	notCarriedPick: (label: string) => string;
	/** A lock on another source in that line: "the lock on invoices". */
	notCarriedLock: (source: string) => string;
	/** The dashboard's own time zone in that line: "the dashboard's time zone (Pacific/Auckland)". */
	notCarriedZone: (zone: string) => string;
	/** Copy link. */
	exploreLinkCopied: string;
	exploreCopyByHand: string;
	exploreTooLarge: string;
	/** The Add to dashboard panel. */
	exploreAddTitle: string;
	exploreSearch: string;
	exploreNewDashboard: string;
	exploreNewTitle: string;
	exploreCreate: string;
	exploreNoMatch: string;
	exploreLoading: string;
	exploreListFailed: string;
	exploreTryAgain: string;
	exploreAdding: string;
	/** Under the list: a tile reads its dashboard's dates, which may not be the chart's. */
	exploreFollowsDates: string;
	/** Why a pick was refused, beside its row. */
	exploreCannotEdit: string;
	exploreRemoved: string;
	exploreOutOfDate: string;
	/** Save to tile refused. */
	exploreTileGone: string;
	exploreNoStore: string;
	/** Explore's page could not be loaded (said by a host that draws it, such as the Vue one). */
	exploreFailed: string;
};

export const ENGLISH_EXPLORE: ExploreMessages = {
	explore: "Explore",
	exploreTile: (title) => `Explore ${title}`,
	explorePage: "Explore",
	exploreAdd: "Add to dashboard",
	exploreCopyLink: "Copy link",
	exploreStartOver: "Start over",
	exploreSaveToTile: "Save to tile",
	exploreSaving: "Saving…",
	notCarried: (names) => `Not carried over: ${names.join(", ")}.`,
	notCarriedPick: (label) => `${label} filter`,
	notCarriedLock: (source) => `the lock on ${source}`,
	notCarriedZone: (zone) => `the dashboard's time zone (${zone})`,
	exploreLinkCopied: "Link copied",
	exploreCopyByHand: "Copy this link:",
	exploreTooLarge: "This chart is too large for a link. Add it to a dashboard to share it.",
	exploreAddTitle: "Add to dashboard",
	exploreSearch: "Search dashboards",
	exploreNewDashboard: "New dashboard",
	exploreNewTitle: "Title of the new dashboard",
	exploreCreate: "Create and add",
	exploreNoMatch: "No dashboard matches.",
	exploreLoading: "Loading dashboards…",
	exploreListFailed: "The dashboards could not be loaded.",
	exploreTryAgain: "Try again",
	exploreAdding: "Adding…",
	exploreFollowsDates:
		"A chart on a dashboard reads the dashboard's dates. To keep its own, turn on Lock date range when you edit it.",
	exploreCannotEdit: "You can't edit this dashboard.",
	exploreRemoved: "This dashboard was removed.",
	exploreOutOfDate:
		"Your draft of this dashboard changed elsewhere, so nothing was written. Try again.",
	exploreTileGone: "That tile is no longer on the dashboard.",
	exploreNoStore: "This dashboard can't be changed here.",
	exploreFailed: "Explore could not be loaded.",
};
