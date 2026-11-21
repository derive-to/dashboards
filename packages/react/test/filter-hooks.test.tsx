import type { Control } from "@derive-to/dashboards-core";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { DashboardsProvider, fieldOf, useControlValues } from "../src/index";
import { fakeClient } from "./fake";

const priority: Extract<Control, { kind: "filter" }> = {
	id: "priority",
	label: "Priority",
	kind: "filter",
	member: "task.priority",
	ops: ["equals", "in"],
	values: ["low", "medium", "high", "urgent"],
	multi: true,
};

const wrapper = ({ children }: { children: ReactNode }) => (
	<DashboardsProvider client={fakeClient([])} locale="en-US">
		{children}
	</DashboardsProvider>
);

describe("filter hooks", () => {
	it("a control's own values are the same array from render to render", () => {
		// A bar that keeps values in an effect would loop forever on a new array each render.
		const { result, rerender } = renderHook(() => useControlValues(priority), { wrapper });
		const first = result.current.values;
		rerender();
		expect(result.current.values).toBe(first);
		expect(first).toEqual(["low", "medium", "high", "urgent"]);
	});

	it("a search narrows a control's own values", () => {
		const { result } = renderHook(() => useControlValues(priority, { search: "ur" }), { wrapper });
		expect(result.current.values).toEqual(["urgent"]);
	});

	it("fieldOf finds a field on its own source and through a join", () => {
		const meta = {
			sources: [
				{
					name: "task",
					label: "Task",
					measures: [],
					dimensions: [{ id: "task.status", label: "Status", type: "string" as const }],
					joins: [{ name: "assignee", label: "Assignee", source: "person" }],
				},
				{
					name: "person",
					label: "Person",
					measures: [],
					dimensions: [{ id: "person.name", label: "Name", type: "string" as const }],
					joins: [],
				},
			],
		};
		expect(fieldOf(meta, "task.status")?.label).toBe("Status");
		expect(fieldOf(meta, "task.assignee.name")?.id).toBe("person.name");
		expect(fieldOf(meta, "task.nothing")).toBeUndefined();
		// Only ids core's `parseMemberId` reads name a field.
		expect(fieldOf(meta, "task.assignee.name.extra")).toBeUndefined();
	});
});
