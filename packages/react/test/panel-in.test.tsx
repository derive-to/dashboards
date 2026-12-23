import { defineKind } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
	kindView,
} from "../src/index";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

const note = defineKind("note", {
	label: "Note",
	options: z.object({ body: z.string() }),
	queries: {},
	add: { opens: "nothing" },
	start: () => ({ options: { body: "" }, size: { w: 4, h: 2 } }),
});
const kinds = [kindView(note, { Tile: ({ options }) => <p>{options.body}</p> })];

/** A page with a panel of its own beside the dashboard, lent to all the dashboard opens. */
function Page({ client }: { client: DashboardsClient }) {
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	return (
		<DashboardsProvider client={client} kinds={kinds} locale="en-US">
			<Dashboard id="default:acme" startEditing panelIn={panel} />
			<section aria-label="Side panel" ref={setPanel} />
		</DashboardsProvider>
	);
}

const side = () => screen.getByRole("region", { name: "Side panel" });

describe("the dashboard's panels in the host's own (panelIn)", () => {
	it("opens there, leaves the tiles their room, and closes from it", async () => {
		render(<Page client={draftClient().client} />);
		fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
		await within(side()).findByRole("heading", { name: "Add widget" });
		expect(document.querySelector<HTMLElement>(".dd-dashboard")?.dataset["panel"]).toBe("false");
		expect(document.querySelector(".dd-dashboard .dd-panel")).toBeNull();
		fireEvent.click(within(side()).getByRole("button", { name: "Close" }));
		await waitFor(() => {
			expect(side().querySelector(".dd-panel")).toBeNull();
		});
	});
});

describe("adding a widget the server refuses", () => {
	it("says why, and never that the draft is saved", async () => {
		const message = "note.body: write something.";
		let asked = 0;
		const client: DashboardsClient = {
			...draftClient().client,
			applyDraft: () => {
				asked++;
				return Promise.reject(new DashboardsError(400, { code: "EDIT_REFUSED", message }));
			},
		};
		render(<Page client={client} />);
		fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
		fireEvent.click(await within(side()).findByRole("button", { name: /^Note/u }));
		await screen.findByText(message);
		await new Promise((resolve) => {
			setTimeout(resolve, 50);
		});
		expect(screen.queryByText(message)).not.toBeNull();
		expect(screen.queryByText("Draft saved")).toBeNull();
		expect(asked).toBe(1);
	});
});
