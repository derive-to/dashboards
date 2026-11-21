import { setTimeout as sleep } from "node:timers/promises";
import type { Command, Resource, Viewer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { checkCommands } from "../src/checks";
import type { Runtime } from "../src/execute";
import { fixtureOptions } from "./fixture";

// An edit that adds filters asks the host whether the editor may read each field. A host's
// check may read its own database, and a dashboard names many fields, more since one filter
// can name a field on each source: asked one after another, a save waited for every answer in
// turn.

const VIEWER: Viewer = { id: "u1", tenant: { org: "a" }, roles: ["admin"] };
const BOARD: Resource = { kind: "dashboard", id: "default:tasks" };

/** The host's answer for a field, by its id. */
type Can = (field: string) => Promise<boolean>;

const { model } = fixtureOptions().options;

/** What a resource is asked by: a field's id, or its kind for one that has none. */
const named = (resource: Resource) => ("id" in resource ? resource.id : resource.kind);

/** A runtime that holds only what the checks read: the model and the host's access rule. */
const runtime = (can: Can) => {
	const access = {
		can: (_viewer: Viewer, _verb: string, resource: Resource) => can(named(resource)),
	};
	// SAFETY: `checkCommands` reads `options.model` and `options.access` alone for a filter.
	return { options: { model, access } } as unknown as Runtime;
};

const filter = (id: string, member: string): Command => ({
	commandId: `add-${id}`,
	type: "control.add",
	control: { id, label: id, kind: "filter", member, ops: ["equals"], multi: true },
});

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
		await checkCommands(runtime(can), VIEWER, BOARD, THREE);
		expect(asked.most).toBe(3);
	});

	it("are each asked once, however many filters name one", async () => {
		const fields: string[] = [];
		const can: Can = (field) => {
			fields.push(field);
			return Promise.resolve(true);
		};
		await checkCommands(runtime(can), VIEWER, BOARD, [...THREE, filter("d", "task.status")]);
		expect(fields.toSorted()).toEqual(["task.createdAt", "task.owner", "task.status"]);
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
			return field === "task.owner";
		};
		await expect(checkCommands(runtime(can), VIEWER, BOARD, THREE)).rejects.toMatchObject({
			status: 403,
			code: "FORBIDDEN",
			message: 'A filter on "task.status" needs view on it.',
		});
	});
});
