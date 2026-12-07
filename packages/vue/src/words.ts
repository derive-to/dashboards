import type { Messages } from "@derive-to/dashboards-react";

// The words a Vue component shows itself: while React is on its way, and when it could not be
// loaded. After that every word on the page is React's.

/** The messages those words are, by the names the React components know them by. */
export type Words = Pick<
	Messages,
	"loading" | "dashboardFailed" | "listFailed" | "exploreFailed" | "drillRetry"
>;

/**
 * Their English, as the React package's own `ENGLISH` has it (`test/words.test.ts` holds each
 * to it). Written again here because that table is loaded with React, and these are shown
 * before it.
 */
export const WORDS: Words = {
	loading: "Loading",
	dashboardFailed: "This dashboard could not be loaded.",
	listFailed: "The dashboards could not be loaded.",
	exploreFailed: "Explore could not be loaded.",
	drillRetry: "Try again",
};

/** The host's own words where it gave them (`messages` on the provider), else the English. */
export function wordsOf(messages: Partial<Messages> | undefined): Words {
	const word = (name: keyof Words) => messages?.[name] ?? WORDS[name];
	return {
		loading: word("loading"),
		dashboardFailed: word("dashboardFailed"),
		listFailed: word("listFailed"),
		exploreFailed: word("exploreFailed"),
		drillRetry: word("drillRetry"),
	};
}
