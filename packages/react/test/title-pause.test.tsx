import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

describe("renaming a dashboard", () => {
	it("saves the name once typing pauses, without leaving the field", async () => {
		const fake = draftClient();
		render(
			<DashboardsProvider client={fake.client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		const field = await screen.findByRole("textbox", { name: "Dashboard title" });
		field.focus();
		fireEvent.change(field, { target: { value: "Renamed" } });
		expect(fake.applied).toEqual([]);
		await waitFor(
			() => {
				expect(fake.applied).toMatchObject([[{ type: "meta.set", title: "Renamed" }]]);
			},
			{ timeout: 2000 },
		);
		expect(document.activeElement).toBe(field);
	});
});
