import type { Clash, CommandBody, EditStep } from "@derive-to/dashboards-core";
import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, published, ready } from "./draft-fixture";

/** The steps of a draft: typing joined, several taken back at once, and back after a publish. */
beforeAll(() => ready);

type Steps = { steps: EditStep[]; published?: number };
const steps = async (dashboardId: string, viewer = "admin") =>
	(await ask("/dashboards/draft/steps", viewer, { dashboardId })).body as unknown as Steps;
let made = 0;
const edit = (dashboardId: string, revision: number, body: CommandBody, more = {}) => {
	made += 1;
	return ask("/dashboards/draft/apply", "admin", {
		dashboardId,
		expectedRevision: revision,
		commands: [{ commandId: `c${String(made)}`, ...body }],
		...more,
	});
};
const title = (text: string, step?: string): CommandBody => ({
	type: "widget.update",
	id: "w1",
	title: text,
	...(step === undefined ? {} : { step }),
});
const open = (dashboardId: string) => ask("/dashboards/draft/start", "admin", { dashboardId });

describe("the steps of a draft", () => {
	it("joins edits of one named step, so Undo takes a stretch of typing back at once", async () => {
		const id = await published("typing", 1);
		await open(id);
		await edit(id, 0, title("H", "typing:1"));
		await edit(id, 1, title("He", "typing:1"));
		const third = await edit(id, 2, title("Hel", "typing:1"));
		expect(third.body.draft).toMatchObject({ revision: 3, steps: 1 });
		const fourth = await edit(id, 3, title("Other", "typing:2"));
		expect(fourth.body.draft?.steps).toBe(2);
		expect((await steps(id)).steps.map((s) => s.commands.length)).toEqual([3, 1]);
		await ask("/dashboards/draft/undo", "admin", { dashboardId: id, expectedRevision: 4 });
		const back = await ask("/dashboards/draft/undo", "admin", {
			dashboardId: id,
			expectedRevision: 5,
		});
		expect(back.body.draft?.doc.widgets.w1?.title).toBe("Tasks");
		expect(back.body.draft?.steps).toBe(0);
	});

	it("takes several steps back at once, and gives their commands back for Redo", async () => {
		const id = await published("several", 1);
		await open(id);
		await edit(id, 0, title("One"));
		await edit(id, 1, title("Two"));
		await edit(id, 2, title("Three"));
		const back = await ask("/dashboards/draft/undo", "admin", {
			dashboardId: id,
			expectedRevision: 3,
			count: 2,
		});
		expect(back.body.draft?.doc.widgets.w1?.title).toBe("One");
		expect(back.body.undone).toHaveLength(2);
	});

	it("takes a step of the last publish back as a new draft, and Redo puts it back", async () => {
		const id = await published("after", 1);
		await open(id);
		await edit(id, 0, title("One"));
		await edit(id, 1, title("Two"));
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 2,
			requestId: "after-two",
			head: 1,
		});
		expect(await steps(id)).toMatchObject({ published: 2, steps: [{}, {}] });
		const undo = { dashboardId: id, expectedRevision: 0, published: 2 };
		const back = await ask("/dashboards/draft/undo", "admin", undo);
		expect(back.body.draft?.doc.widgets.w1?.title).toBe("One");
		expect(back.body.undone).toEqual([{ type: "widget.update", id: "w1", title: "Two" }]);
		// Another person's publish is not this one's to take back.
		await ask("/dashboards/draft/discard", "admin", { dashboardId: id, expectedRevision: 1 });
		expect((await ask("/dashboards/draft/undo", "narrow", undo)).body.error?.code).toBe(
			"NOTHING_TO_UNDO",
		);
	});
});

describe("two people's changes to one value", () => {
	it("are named with what it was and what each made it, and one pick takes the other's", async () => {
		const id = await published("clash", 1);
		await open(id);
		await edit(id, 0, title("Mine"));
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ commandId: "theirs", ...title("Theirs") }],
		});
		await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "clash-n",
			head: 1,
		});
		const preview = await ask("/dashboards/draft/preview", "admin", { dashboardId: id });
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the preview's own field
		const { clashes } = preview.body as unknown as { clashes: Clash[] };
		expect(clashes).toEqual([
			{
				at: ["widgets", "w1", "title"],
				was: "Tasks",
				yours: "Mine",
				theirs: "Theirs",
				widget: { id: "w1", title: "Theirs" },
			},
		]);
		const unknown = await ask("/dashboards/draft/rebase", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			head: 2,
			theirs: [["widgets", "w9", "title"]],
		});
		expect(unknown.body.error?.code).toBe("EDIT_REFUSED");
		const rebased = await ask("/dashboards/draft/rebase", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			head: 2,
			theirs: clashes.map((c) => c.at),
		});
		expect(rebased.body.doc?.widgets.w1?.title).toBe("Theirs");
	});
});

describe("an agent on its person's draft", () => {
	it("edits it as itself, and the person sees the step and publishes it", async () => {
		const id = await published("agent", 1);
		await open(id);
		const applied = await ask("/dashboards/draft/apply", "agent", {
			dashboardId: id,
			expectedRevision: 0,
			forPerson: true,
			commands: [add("by-agent", "w2")],
		});
		expect(applied.status).toBe(200);
		expect((await steps(id)).steps).toMatchObject([{ by: { id: "research-bot", kind: "agent" } }]);
		const refused = await edit(id, 1, title("x"), { forPerson: true });
		expect(refused.body.error?.code).toBe("BODY_INVALID");
	});
});
