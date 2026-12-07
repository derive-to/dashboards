import { ENGLISH } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { WORDS, wordsOf } from "../src/words";

describe("the words Vue shows before React has loaded", () => {
	it("are the React package's own English, word for word", () => {
		expect(WORDS).toEqual({
			loading: ENGLISH.loading,
			dashboardFailed: ENGLISH.dashboardFailed,
			listFailed: ENGLISH.listFailed,
			exploreFailed: ENGLISH.exploreFailed,
			drillRetry: ENGLISH.drillRetry,
		});
	});

	it("are the host's where it gave them, and the English for the rest", () => {
		expect(wordsOf({ loading: "Chargement" })).toEqual({ ...WORDS, loading: "Chargement" });
		expect(wordsOf({})).toEqual(WORDS);
	});
});
