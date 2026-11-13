import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { doc, fakeClient } from "./fake";

afterEach(cleanup);

describe("editing", () => {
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
