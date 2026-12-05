import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

/** A published dashboard made here, in a draft, for a viewer who may or may not manage it. */
async function editing(manage: boolean) {
	const fake = draftClient();
	const archived: string[] = [];
	const onRemoved = vi.fn<() => void>();
	const client = {
		...fake.client,
		getDashboard: async (id: string) => ({
			...(await fake.client.getDashboard(id)),
			can: { edit: true, manage },
		}),
		archiveDashboard: (id: string) => {
			archived.push(id);
			return Promise.resolve({ archived: true as const });
		},
	};
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Dashboard id="d1" onRemoved={onRemoved} />
		</DashboardsProvider>,
	);
	fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
	await screen.findByRole("button", { name: "Undo" });
	return { archived, onRemoved };
}

describe("deleting a published dashboard", () => {
	it("asks once in the bar, then archives it and tells the host", async () => {
		const { archived, onRemoved } = await editing(true);
		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(screen.getByText("Delete this dashboard for everyone?")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
		expect(archived).toEqual([]);
		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		fireEvent.click(screen.getByRole("button", { name: "Delete dashboard" }));
		await waitFor(() => {
			expect(onRemoved).toHaveBeenCalledOnce();
		});
		expect(archived).toEqual(["d1"]);
	});

	it("is not offered without manage", async () => {
		await editing(false);
		expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
	});
});
