import type { Change, CommandBody, OverlapPart, WidgetPart } from "@derive-to/dashboards-core";
import { type Arranged, arranged } from "./marks";

/** The words of reviewing, publishing, history and links. Part of `Messages`. */
export type ReviewMessages = {
	/** The edit bar. */
	noChangesYet: string;
	changeCount: (n: number) => string;
	saving: string;
	draftSaved: string;
	redo: string;
	reviewAndPublish: string;
	/** Said after Undo and Redo, with what they stepped: "Undid: moved “Hours”". */
	undid: (what: string) => string;
	redid: (what: string) => string;
	/** An edit in words, from its first command and the widget's title; `how` for a move. */
	undone: (type: CommandBody["type"], title: string | undefined, how?: Arranged) => string;
	/** The review panel. */
	reviewTitle: string;
	nothingToPublish: string;
	publishVersion: (n: number) => string;
	mergedOver: (who: string | undefined, n: number) => string;
	sinceYouStarted: string;
	yourChanges: string;
	cannotApply: string;
	dropChange: string;
	/** A drop asking to be pressed again: it cannot be undone. */
	dropForGood: string;
	/** Widgets the person and the newer version both changed; the person's change applies on top. */
	bothChanged: string;
	/** What both changed on a widget, and that the person's change applies on top. */
	alsoChanged: (who: string | undefined, n: number, parts: readonly OverlapPart[]) => string;
	/** Both titles, when both renamed it. */
	bothTitles: (theirs: string, yours: string) => string;
	/** Drops the person's changes to the widget, so the newer version's stand. */
	keepTheirs: (removed: boolean) => string;
	putBack: string;
	decideFirst: string;
	/** Under Publish, for a new dashboard with no widgets. */
	addWidgetFirst: string;
	headMoved: (n: number, who: string | undefined) => string;
	/** Why a change to a widget no longer applies: the newer version removed it. */
	widgetGone: string;
	layoutGaps: string;
	closeGaps: string;
	pullLeft: string;
	/** One change, in words. */
	change: (change: Change) => string;
	/** Under the changes: tiles that moved only to make room for them. */
	shifted: (n: number) => string;
	/** The mark a changed tile carries. */
	marks: Record<"new" | "edited" | Arranged | "removed" | "notInCurrent" | "changedSince", string>;
	/** After a publish. */
	published: (version: number, changes: number) => string;
	/** After a restore, or Undo of a publish: which version came back, as which. */
	restoredAs: (restored: number, version: number) => string;
	viewInHistory: string;
	dismiss: string;
	/** History. */
	viewingVersion: (n: number) => string;
	backToCurrent: string;
	copyToNew: string;
	copyOf: (title: string) => string;
	restoreAs: (n: number) => string;
	restoreVersionAsk: (n: number, next: number) => string;
	/** Under the history, when there are earlier versions to load. */
	showEarlier: string;
	/** Beside a version an agent published. */
	byAgent: string;
	/** Links and the list. */
	share: string;
	linkCopied: string;
	droppedFromLink: (names: readonly string[]) => string;
	searchDashboards: string;
	copyLink: string;
	/** Copy link's name to a screen reader, which says which dashboard it links. */
	copyLinkTo: (title: string) => string;
	noMatches: string;
};

const PARTS: Record<WidgetPart, string> = {
	title: "title",
	kind: "chart type",
	description: "description",
	display: "display",
	query: "data",
};

const ARRANGED: Record<Arranged, string> = {
	moved: "Moved",
	resized: "Resized",
	movedAndResized: "Moved and resized",
};

const list = (items: readonly string[]) =>
	items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`;

/** A widget by its name, or as one where it has none (a note may go without). */
const named = (title: string | undefined) =>
	title === undefined || title === "" ? "a widget" : `“${title}”`;

type WidgetChange = Extract<Change, { widget: string }>;

const isWidgetChange = (change: Change): change is WidgetChange => "widget" in change;

/** A change to one widget, in words. */
function widgetInEnglish(c: WidgetChange): string {
	switch (c.kind) {
		case "widget.added":
			return `Added ${named(c.title)}`;
		case "widget.removed":
			return `Removed ${named(c.title)}`;
		case "widget.edited":
			return `Changed the ${list(c.parts.map((p) => PARTS[p]))} of ${named(c.title)}`;
		case "widget.moved":
			return c.from?.tab === c.to?.tab
				? `${ARRANGED[arranged(c.from, c.to)]} ${named(c.title)}`
				: `Moved ${named(c.title)} to another tab`;
	}
}

type TabChange = Extract<Change, { tab: string }>;

const isTabChange = (change: Change): change is TabChange => "tab" in change;

/** A change to a tab, in words. */
function tabInEnglish(c: TabChange): string {
	switch (c.kind) {
		case "tab.added":
			return `Added the tab “${c.title}”`;
		case "tab.removed":
			return `Removed the tab “${c.title}”`;
		case "tab.renamed":
			return `Renamed a tab to “${c.title}”`;
		case "tab.moved":
			return `Moved the tab “${c.title}”`;
	}
}

const CONTROL_DONE = {
	"control.added": "Added",
	"control.removed": "Removed",
	"control.changed": "Changed",
	"control.moved": "Moved",
};

/** One change in words. */
function changeInEnglish(change: Change): string {
	if (isWidgetChange(change)) return widgetInEnglish(change);
	if (isTabChange(change)) return tabInEnglish(change);
	if ("label" in change) return `${CONTROL_DONE[change.kind]} the filter “${change.label}”`;
	switch (change.kind) {
		case "meta":
			if (change.title === undefined) return "Changed the description";
			return `Renamed the dashboard to “${change.title.to}”${change.description ? " and changed the description" : ""}`;
		case "scope":
			return "Changed what this dashboard shows by default";
		case "ext":
			return "Changed this dashboard's settings";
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
	undid: (what) => `Undid: ${what}`,
	redid: (what) => `Redid: ${what}`,
	undone: (type, title, how = "moved") => {
		const it = named(title);
		const words: Record<CommandBody["type"], string> = {
			"meta.set": title === undefined ? "changed the description" : "renamed the dashboard",
			"widget.add": `added ${it}`,
			"widget.remove": `removed ${it}`,
			"widget.setQuery": `changed the data of ${it}`,
			"widget.removeQuery": `changed the data of ${it}`,
			"widget.update": `edited ${it}`,
			"widget.move": `${ARRANGED[how].toLowerCase()} ${it}`,
			"control.add": "added a filter",
			"control.update": "changed a filter",
			"control.move": "moved a filter",
			"control.remove": "removed a filter",
			"scope.set": "changed the default filters",
			"lock.set": "changed the lock",
			"lock.remove": "changed the lock",
			"tab.add": "added a tab",
			"tab.update": "renamed a tab",
			"tab.move": "moved a tab",
			"tab.arrange": "arranged the tab",
			"tab.remove": "removed a tab",
			"ext.set": "changed the settings",
			"ext.remove": "changed the settings",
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
	dropForGood: "Drop your change: Undo can't bring it back",
	bothChanged: "Changed by both of you",
	alsoChanged: (who, n, parts) => {
		const by = `${who ?? "Someone"} changed it in version ${String(n)}`;
		if (parts.includes("removed")) return `${by}, and you removed it.`;
		const what = list(
			parts.flatMap((p) => (p === "removed" ? [] : [p === "place" ? "place" : PARTS[p]])),
		);
		return `${who ?? "Someone"} changed its ${what} in version ${String(n)}, and so did you. Yours applies on top.`;
	},
	bothTitles: (theirs, yours) => `Theirs: “${theirs}”. Yours: “${yours}”.`,
	keepTheirs: (removed) => (removed ? "Keep it" : "Keep theirs"),
	putBack: "Put the widget back",
	decideFirst: "Decide each change that no longer applies, then publish.",
	addWidgetFirst: "Add a widget to publish this dashboard.",
	headMoved: (n, who) =>
		`${who ?? "Someone"} published version ${String(n)} just now. Showing your changes on top of it.`,
	widgetGone: "its tile was removed in the version you are publishing over.",
	layoutGaps: "The layout has gaps.",
	closeGaps: "Pull tiles left",
	pullLeft: "Pull tiles left",
	change: changeInEnglish,
	shifted: (n) =>
		n === 1 ? "1 tile shifted to make room" : `${String(n)} tiles shifted to make room`,
	marks: {
		new: "New",
		edited: "Edited",
		...ARRANGED,
		removed: "Removed",
		notInCurrent: "Not in current",
		changedSince: "Changed since",
	},
	restoredAs: (restored, version) =>
		`Restored version ${String(restored)} as version ${String(version)}`,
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
	byAgent: "published by an agent",
	showEarlier: "Show earlier versions",
	share: "Share",
	linkCopied: "Link copied. It opens with this tab and these filters.",
	droppedFromLink: (names) =>
		`This link asked for ${list(names.map((n) => `“${n}”`))}, which this dashboard does not have or cannot use, so it is shown without ${names.length === 1 ? "it" : "them"}.`,
	searchDashboards: "Search dashboards",
	copyLink: "Copy link",
	copyLinkTo: (title) => `Copy link to ${title}`,
	noMatches: "No dashboards match.",
};
