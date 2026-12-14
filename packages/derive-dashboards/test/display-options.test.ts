import { beforeAll, describe, expect, it } from "vitest";
import { ask, published, ready } from "./draft-fixture";

beforeAll(() => ready);

/** The error of a refused edit as the client reads it: its code, and each issue's code and path. */
const refusal = (answer: { status: number; body: unknown }) => {
	// SAFETY: a refusal's body is `{ error: { code, message, issues } }` (`errorResponse`).
	const { error } = answer.body as {
		error?: { code: string; issues?: { code: string; path: (string | number)[] }[] };
	};
	return [answer.status, error?.code, (error?.issues ?? []).map((i) => [i.code, i.path.join(".")])];
};

const update = (commandId: string, more: object) => ({
	commandId,
	type: "widget.update",
	id: "w1",
	...more,
});

describe("an edit that sets a display option, through the edit endpoint", () => {
	it("is refused when the option is of the wrong type, named at the option, and nothing is kept", async () => {
		const dashboardId = await published("Typed", 1);
		await ask("/dashboards/draft/start", "admin", { dashboardId });
		const wrong = await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: 0,
			commands: [update("typed-1", { kind: "line", display: { colors: "red" } })],
		});
		expect(refusal(wrong)).toEqual([
			400,
			"EDIT_REFUSED",
			[["DISPLAY_INVALID", "widgets.w1.display.colors"]],
		]);
		const right = await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: 0,
			commands: [
				update("typed-2", { kind: "line", display: { colors: { Done: "#0a0" }, ours: 1 } }),
			],
		});
		expect(right.status).toBe(200);
		expect(right.body.draft?.revision).toBe(1);
	});

	it("is applied when it leaves an option as it was, and when its kind is not the library's", async () => {
		const dashboardId = await published("Kept", 1);
		await ask("/dashboards/draft/start", "admin", { dashboardId });
		// A host's own kind keeps its own options, unchecked.
		const own = await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: 0,
			commands: [update("kept-1", { kind: "gauge", display: { colors: "red" } })],
		});
		expect(own.status).toBe(200);
		// Now the option is stored, of a type a line does not take. A save that sends it back
		// unchanged, as the builder does with every save, is still applied.
		const resent = await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: 1,
			commands: [update("kept-2", { kind: "line", title: "Renamed", display: { colors: "red" } })],
		});
		expect(resent.status).toBe(200);
		// Undo replays the draft's stored commands through the reducer: it still works.
		const undone = await ask("/dashboards/draft/undo", "admin", {
			dashboardId,
			expectedRevision: 2,
		});
		expect(undone.status).toBe(200);
	});
});

it.each(["m1", "n"])("does not let a query redirect the existing %s headline", async (value) => {
	const dashboardId = await published(`Actual-${value}`, 1);
	const apply = (expectedRevision: number, ...commands: object[]) =>
		ask("/dashboards/draft/apply", "admin", { dashboardId, expectedRevision, commands });
	await ask("/dashboards/draft/start", "admin", { dashboardId });
	expect((await apply(0, update("select", { display: { value } }))).status).toBe(200);
	const replace = {
		type: "widget.setQuery",
		name: "main",
		id: "w1",
		commandId: "replace",
		query: { kind: "aggregate", source: "task", measures: [{ id: "plan", measure: "task.count" }] },
	};
	expect(refusal(await apply(1, replace))).toEqual([
		400,
		"EDIT_REFUSED",
		[["DISPLAY_INVALID", "widgets.w1.display.value"]],
	]);
	const chosen = await apply(1, replace, update("choose", { display: { value: "plan" } }));
	expect(chosen.status).toBe(200);
});
