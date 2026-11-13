import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, count, published, ready } from "./draft-fixture";

beforeAll(() => ready);

/** What an agent or script sending odd requests found: each is answered plainly, never a 500. */

const codeOf = (r: { status: number; body: { error?: { code: string } } }) => [
	r.status,
	r.body.error?.code,
];

async function draftOf(id: string) {
	return (await ask("/dashboards/draft/start", "admin", { dashboardId: id })).body;
}

describe("retries and reuse", () => {
	it("acknowledges a batch sent again with the revision it was first sent against", async () => {
		const id = await published("Retry", 1);
		const draft = await draftOf(id);
		const batch = {
			dashboardId: id,
			expectedRevision: draft.revision,
			commands: [add("rt-1", "r1")],
		};
		await ask("/dashboards/draft/apply", "admin", batch);
		const again = await ask("/dashboards/draft/apply", "admin", batch);
		expect(again.body).toMatchObject({ acknowledged: ["rt-1"], draft: { revision: 1 } });
	});

	it("refuses a request id that already published, when new edits come with it", async () => {
		const id = await published("Reuse", 1);
		await draftOf(id);
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("ru-1", "ru")],
		});
		const reused = await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "Reuse-p1",
			head: 1,
		});
		expect(codeOf(reused)).toEqual([409, "REQUEST_REUSED"]);
		const made = await ask("/dashboards/new", "admin", { title: "First", requestId: "nr-1" });
		expect(made.status).toBe(200);
		const other = await ask("/dashboards/new", "admin", { title: "Second", requestId: "nr-1" });
		expect(codeOf(other)).toEqual([409, "REQUEST_REUSED"]);
	});

	it("tells a retry from another dashboard by its whole document, not its title", async () => {
		const id = await published("Source", 1);
		const blank = { title: "Same", requestId: "nr-2" };
		const first = await ask("/dashboards/new", "admin", blank);
		const retry = await ask("/dashboards/new", "admin", blank);
		expect(first.body.dashboardId).toEqual(expect.any(String));
		expect(retry.body.dashboardId).toBe(first.body.dashboardId);
		const copy = await ask("/dashboards/new", "admin", {
			...blank,
			from: { dashboardId: id, version: 1 },
		});
		expect(codeOf(copy)).toEqual([409, "REQUEST_REUSED"]);
	});

	it("refuses one command id used twice in a batch as the client's mistake, not a busy server", async () => {
		const id = await published("Twice", 1);
		const twice = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: (await draftOf(id)).revision,
			commands: [add("tw", "a"), add("tw", "b")],
		});
		expect(codeOf(twice)).toEqual([400, "DUPLICATE_COMMAND_ID"]);
	});
});

describe("what an edit may add", () => {
	it("refuses a filter on a field the model does not have, or one the editor may not read", async () => {
		const id = await published("Filters", 1);
		const filter = (member: string) => ({
			commandId: `f-${member}`,
			type: "control.add",
			control: { id: "f", label: "F", kind: "filter", member, ops: ["equals"], multi: true },
		});
		const apply = (who: string, member: string) =>
			ask("/dashboards/draft/apply", who, {
				dashboardId: id,
				expectedRevision: 0,
				commands: [filter(member)],
			});
		await draftOf(id);
		expect(codeOf(await apply("admin", "task.ghost"))).toEqual([400, "QUERY_REFERENCE"]);
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		expect(codeOf(await apply("narrow", "task.status"))).toEqual([403, "FORBIDDEN"]);
	});

	it("refuses an unsafe id and a widget with no main query, saying why", async () => {
		const id = await published("Ids", 1);
		const apply = (command: unknown) =>
			ask("/dashboards/draft/apply", "admin", {
				dashboardId: id,
				expectedRevision: 0,
				commands: [command],
			});
		await draftOf(id);
		const proto = await apply({ ...add("i-1", "x"), id: "__proto__" });
		expect(codeOf(proto)).toEqual([400, "BODY_INVALID"]);
		const noMain = await apply({
			...add("i-2", "y"),
			widget: { ...count, queries: { other: count.queries["main"] } },
		});
		expect(codeOf(noMain)).toEqual([400, "BODY_INVALID"]);
		expect(noMain.body.error?.message).toContain('"main"');
	});
});

describe("history", () => {
	it("comes a page of fifty at a time, newest first, each naming where the next starts", async () => {
		const id = await published("Long", 52);
		const first = await ask("/dashboards/versions", "admin", { dashboardId: id });
		expect(first.body.versions?.map((v) => v.version).slice(0, 2)).toEqual([52, 51]);
		expect(first.body.versions).toHaveLength(50);
		expect(first.body).toMatchObject({ next: 3 });
		const rest = await ask("/dashboards/versions", "admin", { dashboardId: id, before: 3 });
		expect(rest.body.versions?.map((v) => v.version)).toEqual([2, 1]);
		expect(rest.body).not.toHaveProperty("next");
	}, 60_000);
});

describe("a dashboard nobody has published", () => {
	it("has no history to anyone, so its id gives nothing away", async () => {
		const made = await ask("/dashboards/new", "admin", { title: "Secret", requestId: "sec-1" });
		const asked = await ask("/dashboards/versions", "member", {
			dashboardId: made.body.dashboardId,
		});
		expect(codeOf(asked)).toEqual([404, "NOT_FOUND"]);
	});
});

describe("plain answers to odd requests", () => {
	it("names the body problem, refuses two documents for one tile, and a head that does not exist", async () => {
		const id = await published("Odd", 1);
		const extra = await ask("/dashboards/get", "admin", { dashboardId: id, nope: 1 });
		expect(codeOf(extra)).toEqual([400, "BODY_INVALID"]);
		const both = await ask("/dashboards/tile", "admin", {
			dashboardId: id,
			widgetId: "w1",
			draft: true,
			at: 1,
		});
		expect(codeOf(both)).toEqual([400, "BODY_INVALID"]);
		await draftOf(id);
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("od-1", "od")],
		});
		const ahead = await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "od-p",
			head: 5,
		});
		expect(codeOf(ahead)).toEqual([409, "HEAD_MOVED"]);
		expect(ahead.body.error?.message).toContain("There is no version 5");
	});
});
