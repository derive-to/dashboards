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

type Of<K extends Change["kind"]> = Change & { kind: K };

/** Each kind of change in words. */
const CHANGES: { [K in Change["kind"]]: (change: Of<K>) => string } = {
	"widget.added": (c) => `Added “${c.title}”`,
	"widget.removed": (c) => `Removed “${c.title}”`,
	"widget.edited": (c) => `Changed the ${list(c.parts.map((p) => PARTS[p]))} of “${c.title}”`,
	"widget.moved": (c) =>
		c.from?.tab === c.to?.tab
			? `Moved or resized “${c.title}”`
			: `Moved “${c.title}” to another tab`,
	meta: (c) =>
		c.title === undefined ? "Changed the description" : `Renamed the dashboard to “${c.title.to}”`,
	"control.added": (c) => `Added the filter “${c.label}”`,
	"control.removed": (c) => `Removed the filter “${c.label}”`,
	lock: () => "Changed what this dashboard is locked to",
};

/** One change in words. */
function changeInEnglish(change: Change): string {
	// The change's own kind picked the entry, so the entry takes this change.
	const say = CHANGES[change.kind] as (change: Change) => string;
	return say(change);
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
