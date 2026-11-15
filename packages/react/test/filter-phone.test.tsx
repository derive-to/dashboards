import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardsProvider, FilterBar } from "../src/index";
import { fakeClient } from "./fake";
import { CONTROLS, draw, phone } from "./filter-fixtures";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("the filter bar on a phone, and in other words", () => {
	it("is one row and a sheet on a phone", async () => {
		vi.stubGlobal("matchMedia", phone);
		const seen = draw();
		fireEvent.click(screen.getByRole("button", { name: "Filters" }));
		const sheet = await screen.findByRole("dialog", { name: "Filters" });
		fireEvent.click(within(sheet).getByRole("button", { name: /Priority/u }));
		fireEvent.click(await within(sheet).findByRole("option", { name: /High/u }));
		expect(seen.at(-1)).toEqual({ priority: { op: "equals", values: ["high"] } });
		await act(async () => {
			fireEvent.keyDown(document, { key: "Escape" });
			await Promise.resolve();
		});
		expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull();
		expect(screen.getByRole("button", { name: "Filters · 1" })).toBeTruthy();
	});

	it("keeps focus inside the phone sheet and the page behind it inert", async () => {
		vi.stubGlobal("matchMedia", phone);
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<FilterBar
					controls={CONTROLS}
					picks={{ status: { op: "notEquals", values: ["done"] } }}
					onChange={() => null}
				/>
			</DashboardsProvider>,
		);
		expect(screen.getByRole("button", { name: "Status is not Done" }).textContent).toContain(
			"is not",
		);
		fireEvent.click(screen.getByRole("button", { name: "Filters · 1" }));
		const sheet = await screen.findByRole("dialog", { name: "Filters" });
		const buttons = within(sheet).getAllByRole("button");
		const last = buttons.at(-1);
		last?.focus();
		fireEvent.keyDown(document, { key: "Tab" });
		expect(document.activeElement).toBe(buttons.at(0));
		const behind = [...document.body.children].filter((e) => !e.contains(sheet));
		expect(behind.every((e) => e.hasAttribute("inert"))).toBe(true);
	});

	it("takes the host's words", async () => {
		render(
			<DashboardsProvider
				client={fakeClient([])}
				locale="de-DE"
				messages={{ filterBar: { filterBy: (label) => `Nach ${label} filtern`, isWord: "ist" } }}
			>
				<FilterBar
					controls={CONTROLS}
					picks={{ team: { op: "equals", values: ["design"] } }}
					onChange={() => null}
				/>
			</DashboardsProvider>,
		);
		expect(screen.getByRole("button", { name: "Nach Status filtern" })).toBeTruthy();
		expect(await screen.findByRole("group", { name: "Team ist Design" })).toBeTruthy();
	});
});
