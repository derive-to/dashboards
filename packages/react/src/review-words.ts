import type { Change, CommandBody, WidgetPart } from "@derive-dashboards/core";

/** The words of reviewing, publishing, history, links and proposals. Part of `Messages`. */
export type ReviewMessages = {
	/** The edit bar. */
	noChangesYet: string;
	changeCount: (n: number) => string;
	saving: string;
	draftSaved: string;
	redo: string;
	reviewAndPublish: string;
	fromProposal: (agent: string) => string;
	/** An agent's own bar: its changes wait for the person it acts for. */
	proposing: string;
	proposedChanges: string;
	undid: (what: string) => string;
	/** What an undone edit was, from its first command and the widget's title: "moved “Hours”". */
	undone: (type: CommandBody["type"], title: string | undefined) => string;
	/** The review panel. */
	reviewTitle: string;
	nothingToPublish: string;
	publishVersion: (n: number) => string;
	mergedOver: (who: string | undefined, n: number) => string;
	sinceYouStarted: string;
	yourChanges: string;
	cannotApply: string;
	dropChange: string;
	putBack: string;
	decideFirst: string;
	headMoved: (n: number) => string;
	layoutGaps: string;
	closeGaps: string;
	pullLeft: string;
	/** One change, in words. */
	change: (change: Change) => string;
	/** The mark a changed tile carries. */
	marks: Record<"new" | "edited" | "moved" | "removed" | "notInCurrent" | "changedSince", string>;
	/** After a publish. */
	published: (version: number, changes: number) => string;
	viewInHistory: string;
	dismiss: string;
	/** History. */
	viewingVersion: (n: number) => string;
	backToCurrent: string;
	copyToNew: string;
	copyOf: (title: string) => string;
	restoreAs: (n: number) => string;
	restoreVersionAsk: (n: number, next: number) => string;
	proposedBy: (agent: string) => string;
	/** Proposals. */
	proposes: (agent: string, changes: number) => string;
	reviewProposal: string;
	decline: string;
	/** Links and the list. */
	share: string;
	linkCopied: string;
	droppedFromLink: (names: readonly string[]) => string;
	searchDashboards: string;
	copyLink: string;
	noMatches: string;
};

const PARTS: Record<WidgetPart, string> = {
	title: "title",
	kind: "chart type",
	display: "display",
	query: "data",
};

const list = (items: readonly string[]) =>
	items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`;

type WidgetChange = Extract<Change, { widget: string }>;

const isWidgetChange = (change: Change): change is WidgetChange => "widget" in change;

/** A change to one widget, in words. */
function widgetInEnglish(c: WidgetChange): string {
	switch (c.kind) {
		case "widget.added":
			return `Added “${c.title}”`;
		case "widget.removed":
			return `Removed “${c.title}”`;
		case "widget.edited":
			return `Changed the ${list(c.parts.map((p) => PARTS[p]))} of “${c.title}”`;
		case "widget.moved":
			return c.from?.tab === c.to?.tab
				? `Moved or resized “${c.title}”`
				: `Moved “${c.title}” to another tab`;
	}
}

/** One change in words. */
function changeInEnglish(change: Change): string {
	if (isWidgetChange(change)) return widgetInEnglish(change);
	switch (change.kind) {
		case "meta":
			return change.title === undefined
				? "Changed the description"
				: `Renamed the dashboard to “${change.title.to}”`;
		case "control.added":
			return `Added the filter “${change.label}”`;
		case "control.removed":
			return `Removed the filter “${change.label}”`;
		case "control.changed":
			return `Changed the filter “${change.label}”`;
		case "lock":
			return "Changed what this dashboard is locked to";
	}
}

const plural = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? "" : "s"}`;

export const ENGLISH_REVIEW: ReviewMessages = {
	noChangesYet: "No changes yet",
	changeCount: (n) => plural(n, "change"),
	saving: "Saving…",
	draftSaved: "Draft saved",
	redo: "Redo",
	reviewAndPublish: "Review and publish",
	fromProposal: (agent) => `From ${agent}'s proposal`,
	proposing: "Proposing changes. The person you act for reviews and publishes them.",
	proposedChanges: "Proposed changes",
	undid: (what) => `Undid: ${what}`,
	undone: (type, title) => {
		const named = title === undefined ? "a widget" : `“${title}”`;
		const words: Record<CommandBody["type"], string> = {
			"meta.set": "renamed the dashboard",
			"widget.add": `added ${named}`,
			"widget.remove": `removed ${named}`,
			"widget.setQuery": `changed the data of ${named}`,
			"widget.update": `edited ${named}`,
			"widget.move": `moved ${named}`,
			"control.add": "added a filter",
			"control.remove": "removed a filter",
			"lock.set": "changed the lock",
			"lock.remove": "changed the lock",
		};
		return words[type];
	},
	reviewTitle: "Review changes",
	nothingToPublish: "Nothing to publish yet.",
	publishVersion: (n) => `Publish version ${String(n)}`,
	mergedOver: (who, n) =>
		`${who ?? "Someone"} published version ${String(n)} while you were editing. Your changes are shown on top of it.`,
	sinceYouStarted: "Since you started",
	yourChanges: "Your changes",
	cannotApply: "No longer applies",
	dropChange: "Drop this change",
	putBack: "Put the widget back",
	decideFirst: "Decide each change that no longer applies, then publish.",
	headMoved: (n) =>
		`Version ${String(n)} was published just now. Showing your changes on top of it.`,
	layoutGaps: "The layout has gaps where widgets were removed.",
	closeGaps: "Close all gaps",
	pullLeft: "Pull tiles left",
	change: changeInEnglish,
	marks: {
		new: "New",
		edited: "Edited",
		moved: "Moved",
		removed: "Removed",
		notInCurrent: "Not in current",
		changedSince: "Changed since",
	},
	published: (version, changes) =>
		`Published version ${String(version)} · ${plural(changes, "change")}`,
	viewInHistory: "View in history",
	dismiss: "Dismiss",
	viewingVersion: (n) => `Viewing version ${String(n)}. This is not the live dashboard.`,
	backToCurrent: "Back to current",
	copyToNew: "Copy to new dashboard",
	copyOf: (title) => `Copy of ${title}`,
	restoreAs: (n) => `Restore as version ${String(n)}`,
	restoreVersionAsk: (n, next) =>
		`Restore version ${String(n)}? It becomes version ${String(next)} for everyone. The versions between stay in history.`,
	proposedBy: (agent) => `from ${agent}'s proposal`,
	proposes: (agent, changes) => `${agent} proposes ${plural(changes, "change")}`,
	reviewProposal: "Review",
	decline: "Decline",
	share: "Share",
	linkCopied: "Link copied. It opens with this tab and these filters.",
	droppedFromLink: (names) =>
		`The link named ${list(names.map((n) => `“${n}”`))}, which this dashboard does not have.`,
	searchDashboards: "Search dashboards",
	copyLink: "Copy link",
	noMatches: "No dashboards match.",
};
