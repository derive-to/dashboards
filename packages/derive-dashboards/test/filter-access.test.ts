import { setTimeout as sleep } from "node:timers/promises";
import type { Command, Resource, Viewer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { checkCommands } from "../src/checks";
import type { Runtime } from "../src/execute";
import { enterScope } from "../src/scope";
import { fixtureOptions } from "./fixture";

// An edit that adds filters asks the host whether the editor may read each field and the source
// it is on, as a free question grouped by the field would. A host's check may read its own
// database, and a dashboard names many fields, more since one filter can name a field on each
// source: asked one after another, a save waited for every answer in turn.

const BOARD: Resource = { kind: "dashboard", id: "default:tasks" };

/** The host's answer for a field, by its id. */
type Can = (field: string) => Promise<boolean>;

const { model } = fixtureOptions().options;

/** What a resource is asked by: a field's id, or its kind for one that has none. */
const named = (resource: Resource) => ("id" in resource ? resource.id : resource.kind);

/**
 * A runtime that holds only what the checks read: the model and the host's access rule. The
 * host lets this editor read the fixture's sensitive field, so each case is about `can` alone.
 */
const runtime = (can: Can, over: unknown = model) => {
	const access = {
		can: (_viewer: Viewer, _verb: string, resource: Resource) => can(named(resource)),
		sensitive: () => true,
	};
	// SAFETY: `checkCommands` reads `options.model` and `options.access` alone for a filter.
	return { options: { model: over, access } } as unknown as Runtime;
};

/** One call of the editor's that saves these edits: what its answers are remembered in. */
async function save(rt: Runtime, commands: readonly Command[]) {
	const viewer: Viewer = { id: "u1", tenant: { org: "a" }, roles: ["admin"] };
	const request = new Request("http://test/dashboards/draft/apply");
	const principal = { channel: "user", viewer } as const;
	await enterScope(rt.options, {
		request,
		principal,
		origin: { kind: "dashboard", id: "default:tasks" },
	});
	await checkCommands(rt, viewer, BOARD, commands);
}

const filter = (id: string, member: string): Command => ({
	commandId: `add-${id}`,
	type: "control.add",
	control: { id, label: id, kind: "filter", member, ops: ["equals"], multi: true },
});

/** The fixture's model with sixty fields on its one source. */
const WIDE = Array.from({ length: 60 }, (_x, at) => `task.field${String(at).padStart(2, "0")}`);
const wide = {
	...model,
	sources: {
		...model.sources,
		task: {
			...model.sources.task,
			dimensions: Object.fromEntries(
				WIDE.map((field) => [
					field.slice("task.".length),
					{ kind: "string", column: field.slice("task.".length), collation: "binary" } as const,
				]),
			),
		},
	},
};

const THREE = [
	filter("a", "task.status"),
	filter("b", "task.createdAt"),
	filter("c", "task.owner"),
];

describe("the fields an edit's filters name", () => {
	it("are asked of the host together, not one after another", async () => {
		const asked = { open: 0, most: 0 };
		const can: Can = async () => {
			asked.open += 1;
			asked.most = Math.max(asked.most, asked.open);
			await sleep(5);
			asked.open -= 1;
			return true;
		};
		await save(runtime(can), THREE);
		// The three fields and the source they are on.
		expect(asked.most).toBe(4);
	});

	it("are each asked once, and their source once, however many filters name one", async () => {
		const fields: string[] = [];
		const can: Can = (field) => {
			fields.push(field);
			return Promise.resolve(true);
		};
		await save(runtime(can), [...THREE, filter("d", "task.status")]);
		expect(fields.toSorted()).toEqual(["task", "task.createdAt", "task.owner", "task.status"]);
	});

	it("refuse the edit for the first field named that the editor may not read, whichever answer came first", async () => {
		// The field named first is answered last.
		const wait = new Map([
			["task.status", 20],
			["task.createdAt", 1],
			["task.owner", 0],
		]);
		const can: Can = async (field) => {
			await sleep(wait.get(field));
			return ["task.owner", "task"].includes(field);
		};
		await expect(save(runtime(can), THREE)).rejects.toMatchObject({
			status: 403,
			code: "FORBIDDEN",
			message: 'A filter on "task.status" needs view on it.',
		});
	});

	it("are asked at most sixteen at a time: a host's pool is not handed every field at once", async () => {
		const asked = { open: 0, most: 0 };
		const can: Can = async () => {
			asked.open += 1;
			asked.most = Math.max(asked.most, asked.open);
			await sleep(2);
			asked.open -= 1;
			return true;
		};
		const many = WIDE.map((field, at) => filter(`f${String(at)}`, field));
		await save(runtime(can, wide), many);
		expect(asked.most).toBe(16);
	});
});

describe("an edit with a mistyped filter field", () => {
	it("asks the host about each member once, also one a right filter names and a typo may have meant", async () => {
		const fields: string[] = [];
		const can: Can = (field) => {
			fields.push(field);
			return Promise.resolve(true);
		};
		// "task.statu" may have meant task.status, which the first filter names already.
		const batch = [filter("right", "task.status"), filter("typo", "task.statu")];
		await expect(save(runtime(can), batch)).rejects.toMatchObject({
			message: '"task.statu" is not a field of the model. Did you mean "task.status"?',
		});
		expect(fields.filter((field) => field === "task.status")).toHaveLength(1);
		// Nor about their source twice: once for the right filter, and not again for the typo.
		expect(fields.filter((field) => field === "task")).toHaveLength(1);
	});

	it("asks the host only about the names the typo could have meant, however many fields the model has", async () => {
		const fields: string[] = [];
		const can: Can = (field) => {
			fields.push(field);
			return Promise.resolve(true);
		};
		// One wrong name among sixty fields: it was answered by asking about all sixty.
		await expect(save(runtime(can, wide), [filter("typo", "task.field07x")])).rejects.toMatchObject(
			{
				code: "EDIT_REFUSED",
				message: '"task.field07x" is not a field of the model. Did you mean "task.field07"?',
			},
		);
		// The source, and the five names nearest the typo.
		expect(fields.length).toBeLessThanOrEqual(6);
		expect(fields).toContain("task.field07");
	});
});
