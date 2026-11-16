import { describe, expect, it } from "vitest";
import { recordDimensions, type SourceDef } from "../src/index";
import { model } from "./drill-model";

const task = model.sources.task;
if (task === undefined) throw new Error("the test model has a task source");

/** The test model with the task source's records set as given. */
const titled = (records: NonNullable<SourceDef["records"]>) => ({
	...model,
	sources: { ...model.sources, task: { ...task, records } },
});

describe("a source's record fields", () => {
	it("lead with the field that names each row, whether or not the columns list it", () => {
		expect(
			recordDimensions(titled({ title: "priority", columns: ["status", "hours"] }), "task"),
		).toEqual(["priority", "status", "hours"]);
		expect(
			recordDimensions(titled({ title: "status", columns: ["hours", "status"] }), "task"),
		).toEqual(["hours", "status"]);
		expect(recordDimensions(titled({ title: "hours" }), "task")).toEqual([
			"hours",
			"status",
			"priority",
			"assigneeId",
			"createdAt",
		]);
	});
});
