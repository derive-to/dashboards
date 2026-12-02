import type { Control } from "@derive-to/dashboards-core";
import { act, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { DashboardsProvider, fieldOf, useControlValues } from "../src/index";
import { ScopeContext } from "../src/scope";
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

	it("reuses a lookup after a later press and reads again when the viewer changes", async () => {
		const client = fakeClient([]);
		const read = vi.spyOn(client, "controlValues");
		const lookup = { ...priority, values: "lookup" as const };
		const Values = () => <span>{useControlValues(lookup).values.join(",")}</span>;
		const picker = (viewer: string, children: ReactNode) => (
			<DashboardsProvider client={client} viewerKey={viewer}>
				<ScopeContext.Provider value={{ dashboardId: "tasks", picks: {} }}>
					{children}
				</ScopeContext.Provider>
			</DashboardsProvider>
		);
		vi.useFakeTimers();
		try {
			const panel = render(picker("one", <Values />));
			await act(async () => {
				await vi.advanceTimersByTimeAsync(0);
			});
			expect(screen.getByText("high,low")).toBeTruthy();
			panel.rerender(picker("one", null));
			await act(async () => {
				await vi.advanceTimersByTimeAsync(15_000);
			});
			panel.rerender(picker("one", <Values />));
			expect(screen.getByText("high,low")).toBeTruthy();
			await act(async () => {
				await vi.advanceTimersByTimeAsync(50);
			});
			expect(read).toHaveBeenCalledTimes(1);
			panel.rerender(picker("two", <Values />));
			await act(async () => {
				await vi.advanceTimersByTimeAsync(0);
			});
			expect(read).toHaveBeenCalledTimes(2);
			panel.unmount();
		} finally {
			vi.useRealTimers();
		}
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
