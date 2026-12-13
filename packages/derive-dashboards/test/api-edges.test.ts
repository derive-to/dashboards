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
	it("replays a version only for the same operation and restore source", async () => {
		const dashboardId = await published("Receipt", 3);
		const restore = (version: number, requestId: string, author = "admin") =>
			ask("/dashboards/restore", author, { dashboardId, version, requestId });
		const publish = (requestId: string) =>
			ask("/dashboards/draft/publish", "admin", {
				dashboardId,
				expectedRevision: 1,
				head: 2,
				requestId,
			});
		const saved = await restore(1, "restore");
		expect(saved.body).toEqual({ dashboardId, version: 4 });
		expect(await restore(1, "restore")).toEqual(saved);
		expect((await publish("Receipt-p3")).body).toEqual({ dashboardId, version: 3 });
		expect([
			codeOf(await restore(1, "Receipt-p3")),
			codeOf(await restore(2, "restore")),
			codeOf(await publish("restore")),
			codeOf(await restore(1, "restore", "narrow")),
		]).toEqual([
			[409, "REQUEST_REUSED"],
			[409, "REQUEST_REUSED"],
			[409, "REQUEST_REUSED"],
			[409, "REQUEST_REUSED"],
		]);
		const history = await ask("/dashboards/versions", "admin", { dashboardId });
		expect(history.body.versions?.map((v) => [v.version, v.restoredFrom])).toEqual([
			[4, 1],
			[3, undefined],
			[2, undefined],
			[1, undefined],
		]);
	});

	it("refuses a second author's use of a version request id and keeps their draft", async () => {
		const dashboardId = await published("Shared", 2);
		await ask("/dashboards/draft/start", "narrow", { dashboardId });
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId,
			expectedRevision: 0,
			commands: [add("my-edit", "mine")],
		});
		const publish = (requestId: string) =>
			ask("/dashboards/draft/publish", "narrow", {
				dashboardId,
				expectedRevision: 1,
				head: 2,
				requestId,
			});
		const restore = await ask("/dashboards/restore", "narrow", {
			dashboardId,
			version: 1,
			requestId: "Shared-p2",
		});
		expect([codeOf(restore), codeOf(await publish("Shared-p2"))]).toEqual([
			[409, "REQUEST_REUSED"],
			[409, "REQUEST_REUSED"],
		]);
		expect((await publish("new-id")).body).toEqual({ dashboardId, version: 3 });
		const read = await ask("/dashboards/get", "member", { dashboardId });
		expect(read.body.document?.widgets.mine).toEqual(count);
	});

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
		const filter = (member: string, also?: readonly string[]) => ({
			commandId: `f-${member}-${String(also)}`,
			type: "control.add",
			control: { id: "f", label: "F", kind: "filter", member, also, ops: ["equals"], multi: true },
		});
		const apply = (who: string, member: string, also?: readonly string[]) =>
			ask("/dashboards/draft/apply", who, {
				dashboardId: id,
				expectedRevision: 0,
				commands: [add("w", "w"), filter(member, also)],
			});
		/** The answer's code, and each issue's code, place and words. */
		const refusal = (r: { status: number; body: unknown }) => {
			// SAFETY: a refusal's body is `{ error: { code, message, issues } }` (`errorResponse`).
			const { error } = r.body as {
				error?: { code: string; issues?: { code: string; path: unknown[]; message: string }[] };
			};
			const issues = error?.issues?.map((i) => [i.code, i.path.join("."), i.message]);
			return [r.status, error?.code, issues];
		};
		await draftOf(id);
		// One mistake, one code: an edit is refused with the same issue a code dashboard is at start.
		expect(refusal(await apply("admin", "task.ghost"))).toEqual([
			400,
			"EDIT_REFUSED",
			[["CONTROL_FIELD", "commands.1.control.member", '"task.ghost" is not a field of the model.']],
		]);
		expect(refusal(await apply("admin", "task.status", ["task.createdAt"]))).toEqual([
			400,
			"EDIT_REFUSED",
			[
				[
					"CONTROL_FIELD",
					"commands.1.control.also.0",
					'"task.createdAt" is on "task", which "task.status" already covers: a tile on "task" would never use it.',
				],
			],
		]);
		// What every object inherits is not a field, as a field or as a source.
		const inherited = ["task.toString", "task.__proto__", "constructor.status"];
		const answers = await Promise.all(inherited.map((member) => apply("admin", member)));
		expect(answers.map((r) => refusal(r)[1])).toEqual(inherited.map(() => "EDIT_REFUSED"));
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		expect(codeOf(await apply("narrow", "task.status"))).toEqual([403, "FORBIDDEN"]);
	});

	it("offers the field a mistyped filter meant, only when the editor may read it", async () => {
		const id = await published("Typos", 1);
		const apply = (who: string) =>
			ask("/dashboards/draft/apply", who, {
				dashboardId: id,
				expectedRevision: 0,
				commands: [
					{
						commandId: "typo",
						type: "control.add",
						control: {
							id: "f",
							label: "F",
							kind: "filter",
							member: "task.statsu",
							ops: ["equals"],
							multi: true,
						},
					},
				],
			});
		await draftOf(id);
		expect((await apply("admin")).body.error?.message).toBe(
			'"task.statsu" is not a field of the model. Did you mean "task.status"?',
		);
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		expect((await apply("narrow")).body.error?.message).toBe(
			'"task.statsu" is not a field of the model.',
		);
	});

	it("says a measure named as a filter's field is a measure, to an editor who may read it", async () => {
		const id = await published("Measures", 1);
		const apply = (who: string) =>
			ask("/dashboards/draft/apply", who, {
				dashboardId: id,
				expectedRevision: 0,
				commands: [
					{
						commandId: "measure",
						type: "control.add",
						control: {
							id: "f",
							label: "F",
							kind: "filter",
							member: "task.count",
							ops: ["equals"],
							multi: true,
						},
					},
				],
			});
		await draftOf(id);
		expect((await apply("admin")).body.error?.message).toBe(
			'"task.count" is a measure, and a filter narrows by a dimension: a field of the rows themselves.',
		);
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
