import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";

afterEach(cleanup);

// Escape in a part of the builder edited in place (a formula, a picker) closes that part alone,
// and focus goes back to what opened it. A host's dialog reads `data-dd-editor` to keep itself
// open, and the kit still closes the editor after the host said it keeps the key.

async function builder() {
	const onCancel = vi.fn<() => void>();
	render(
		<DashboardsProvider client={client([])} locale="en-US">
			<WidgetBuilder onSave={() => {}} onCancel={onCancel} />
		</DashboardsProvider>,
	);
	const search = await screen.findByRole("combobox");
	await screen.findByText("Tasks");
	fireEvent.keyDown(search, { key: "Enter" });
	return onCancel;
}

/** A frame: what the builder does after one (focus going back) is done, as between two presses. */
const frame = () =>
	new Promise<void>((done) => {
		requestAnimationFrame(() => {
			done();
		});
	});

/** Opens Formula as a person does: focus on its chip, then a press. */
async function openFormula() {
	fireEvent.click(screen.getByRole("button", { name: /^Calculations/u, expanded: false }));
	await frame();
	const chip = screen.getByRole("button", { name: "Formula" });
	chip.focus();
	fireEvent.click(chip);
	return chip;
}

const nameBox = () => screen.queryByRole("textbox", { name: "Name" });

it("closes an open formula on Escape, and gives focus back to Formula", async () => {
	const onCancel = await builder();
	const chip = await openFormula();
	const name = nameBox();
	expect(name?.closest("[data-dd-editor]")).not.toBeNull();
	fireEvent.keyDown(name ?? document.body, { key: "Escape" });
	expect(nameBox()).toBeNull();
	// The builder's own Escape (leave, or go to Cancel) does not also run.
	expect(onCancel).not.toHaveBeenCalled();
	await waitFor(() => {
		expect(document.activeElement).toBe(chip);
	});
});

it("closes it when a host's dialog already said it keeps the key", async () => {
	await builder();
	await openFormula();
	const keep = (event: KeyboardEvent) => {
		if ((event.target as Element).closest("[data-dd-editor]") !== null) event.preventDefault();
	};
	document.addEventListener("keydown", keep, { capture: true });
	try {
		fireEvent.keyDown(nameBox() ?? document.body, { key: "Escape" });
		expect(nameBox()).toBeNull();
	} finally {
		document.removeEventListener("keydown", keep, { capture: true });
	}
});

it("gives focus back to a section's add link when its search closes, not to the section's name", async () => {
	await builder();
	fireEvent.click(screen.getByRole("button", { name: /^Group by/u, expanded: false }));
	await frame();
	const add = document.querySelector<HTMLElement>('[data-section="Group by"] .dd-link');
	add?.focus();
	if (add !== null) fireEvent.click(add);
	const search = screen.getAllByRole("combobox").at(-1);
	expect(search?.closest("[data-dd-editor]")).not.toBeNull();
	fireEvent.keyDown(search ?? document.body, { key: "Escape" });
	await waitFor(() => {
		expect(document.activeElement).toBe(add);
	});
});
