import * as core from "@derive-to/dashboards-core/schema";
import { describe, expect, it } from "vitest";
import { isStrict, objectsIn } from "../../core/laws/strict-walk";
import { bodies } from "../src/body";
import { apiInput } from "../src/mcp/api";
import { queryInput } from "../src/mcp/query";
import { call } from "./fixture";

/**
 * Every body an endpoint or an agent's tool takes is built with core's `strict`, as every schema
 * of input is: an unknown key is refused at any depth, with the key it most likely meant. Core's
 * `laws/strict.laws.test.ts` holds the schemas core exports; this law holds the objects this
 * package builds around them, with the same walk.
 */

const schemas = {
	...bodies,
	queryTool: queryInput,
	apiTool: apiInput([{ path: "/dashboards/get", method: "POST" }]),
};
const ofCore = new Set(Object.values(core).flatMap((schema) => objectsIn(schema)));

/** This package's own objects in its bodies that are not built by `strict`, named by their keys. */
const own = Object.entries(schemas).flatMap(([name, schema]) =>
	objectsIn(schema)
		.filter((object) => !ofCore.has(object))
		.map((object) => ({
			name,
			keys: Object.keys(object.shape).join(", "),
			strict: isStrict(object),
		})),
);

const lockTypo = {
	type: "lock.set",
	entry: {
		id: "L",
		on: "task",
		troughh: "x",
		filter: { id: "f", member: "task.status", op: "equals", values: ["done"] },
	},
};
const displayTypo = { type: "widget.update", id: "byStatus", title: "T", dispaly: {} };

/** What applying one command to the fixture's dashboard answers. */
const applied = (command: object) =>
	call("/dashboards/draft/apply", "admin", {
		dashboardId: "default:tasks",
		expectedRevision: 0,
		commands: [{ commandId: "c", ...command }],
	});

describe("every body this package takes", () => {
	it("builds each of its own objects with core's `strict`", () => {
		expect(own.length).toBeGreaterThan(Object.keys(schemas).length);
		expect(own.filter((o) => !o.strict)).toEqual([]);
	});

	it.each([
		["a lock entry", lockTypo, "commands.0.entry", "through"],
		["a widget update", displayTypo, "commands.0", "display"],
	])(
		"refuses a misspelt key inside %s, naming the key it meant",
		async (_name, command, where, meant) => {
			const r = await applied(command);
			expect(r.status).toBe(400);
			expect(r.body.error?.code).toBe("BODY_INVALID");
			expect(r.body.error?.message).toContain(`${where}: Unknown key`);
			expect(r.body.error?.message).toContain(`Did you mean "${meant}"?`);
		},
	);
});
