import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { doc, fakeClient } from "./fake";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

function openingFixture() {
	const { client: editing, tiles } = draftClient();
	const first = Promise.withResolvers<void>();
	let starts = 0;
	const client: DashboardsClient = {
		...editing,
		startDraft: async (id) => {
			starts++;
			if (starts === 1) await first.promise;
			return editing.startDraft(id);
		},
	};
	return { tiles, first, client, starts: () => starts };
}

describe("editing", () => {
	it("keeps focus and one draft request from opening through refusal and retry", async () => {
		const { tiles, first, client, starts } = openingFixture();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const edit = await screen.findByRole("button", { name: "Edit" });
		edit.focus();
		act(() => {
			edit.click();
			edit.click();
		});
		expect(edit.textContent).toBe("Opening editor…");
		fireEvent.click(edit);
		await expect.poll(starts).toBe(1);
		expect(document.activeElement).toBe(edit);
		expect(screen.queryByRole("textbox", { name: "Dashboard title" })).toBeNull();
		expect(tiles.every((request) => request.draft !== true)).toBe(true);
		first.reject(new Error("Draft access denied"));
		expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Draft access denied");
		expect(screen.getByRole("button", { name: "Edit" })).toBe(edit);
		expect(document.activeElement).toBe(edit);
		fireEvent.click(edit);
		expect(await screen.findByRole("button", { name: "+ Add widget" })).toBe(edit);
		expect(document.activeElement).toBe(edit);
		expect(starts()).toBe(2);
		await expect.poll(() => tiles.some((request) => request.draft === true)).toBe(true);
	});

	it("tells the host when a widget editor opens, closes or leaves with the dashboard", async () => {
		const { client } = draftClient();
		const states: boolean[] = [];
		const page = render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard
					id="default:acme"
					startEditing
					onWidgetEditorChange={(open) => {
						states.push(open);
					}}
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "+ Add widget" }));
		expect(states).toEqual([true]);
		fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
		expect(states).toEqual([true, false]);
		fireEvent.click(await screen.findByRole("button", { name: "+ Add widget" }));
		page.unmount();
		expect(states).toEqual([true, false, true, false]);
	});

	it("moves a tile with the arrow keys and resizes it with Shift, one cell a key", async () => {
		const sent: { commands: unknown[] }[] = [];
		const draft = (revision: number) => ({
			dashboardId: "default:acme",
			authorId: "u1",
			generation: 1,
			revision,
			baseVersion: 0,
			doc,
			changes: [],
			steps: revision,
		});
		const client: DashboardsClient = {
			...fakeClient([]),
			getDashboard: (id) =>
				Promise.resolve({
					id,
					version: 0,
					document: doc,
					can: { edit: true, manage: false },
				}),
			startDraft: () => Promise.resolve(draft(0)),
			applyDraft: (request) => {
				sent.push({ commands: [...request.commands] });
				return Promise.resolve({ draft: draft(sent.length), acknowledged: [] });
			},
		};
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		const grip = await screen.findByRole("button", { name: "Move Revenue" });
		fireEvent.keyDown(grip, { key: "ArrowRight" });
		await expect.poll(() => sent.length).toBe(1);
		const idle = () =>
			!screen.getByRole("button", { name: "Edit Revenue" }).hasAttribute("disabled");
		await expect.poll(idle).toBe(true);
		// The move's preview lets go once the draft has it; the next key starts from there.
		await expect.poll(() => document.querySelector('[data-moving="true"]')).toBeNull();
		const corner = screen.getByRole("button", { name: "Resize Revenue" });
		fireEvent.keyDown(corner, { key: "ArrowDown", shiftKey: true });
		await expect.poll(() => sent.length).toBe(2);
		expect(sent).toMatchObject([
			{
				commands: [
					{ type: "widget.move", id: "revenue", tab: "main", at: { x: 1, y: 2, w: 4, h: 2 } },
				],
			},
			{
				commands: [
					{ type: "widget.move", id: "revenue", tab: "main", at: { x: 0, y: 2, w: 4, h: 3 } },
				],
			},
		]);
	});
});
