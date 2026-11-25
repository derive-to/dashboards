import type { ViewState } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsProvider, ENGLISH } from "../src/index";
import { fakeClient } from "./fake";

afterEach(() => {
	cleanup();
	Reflect.deleteProperty(navigator, "clipboard");
});

// The dashboard's Share copies a link with the drill in it, and while a drill is open it is
// behind the drill's modal, where nothing can be pressed. The modal's head offers the same link.

function clipboard(writeText: (text: string) => Promise<void>) {
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

/** A dashboard with the drill of its table's first row open: the modal, and the views links were made of. */
async function drilled() {
	const views: ViewState[] = [];
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Dashboard
				id="default:acme"
				linkFor={(view) => {
					views.push(view);
					return "https://app.example/analytics?the-drill";
				}}
			/>
		</DashboardsProvider>,
	);
	fireEvent.click(
		await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u }),
	);
	const modal = await screen.findByRole("dialog", { name: "By status" });
	return { modal, views };
}

describe("Share in the drill's modal", () => {
	it("copies the link to the dashboard with the drill that is open", async () => {
		const copied: string[] = [];
		clipboard((text) => {
			copied.push(text);
			return Promise.resolve();
		});
		const { modal, views } = await drilled();
		fireEvent.click(await within(modal).findByRole("button", { name: ENGLISH.share }));
		await waitFor(() => {
			expect(copied).toEqual(["https://app.example/analytics?the-drill"]);
		});
		// The view the link was made of is the one shown: the drill is in it.
		expect(views.at(-1)?.drill?.origin.kind).toBe("dashboard");
		expect(within(modal).getByRole("status").textContent).toBe(ENGLISH.linkCopied);
	});

	it("shows the link to copy by hand where the clipboard is refused, and Escape closes that alone", async () => {
		clipboard(() => Promise.reject(new DOMException("Denied", "NotAllowedError")));
		const { modal } = await drilled();
		fireEvent.click(await within(modal).findByRole("button", { name: ENGLISH.share }));
		const field = await within(modal).findByRole<HTMLInputElement>("textbox", {
			name: ENGLISH.shareCopyByHand,
		});
		expect(field.value).toBe("https://app.example/analytics?the-drill");
		const pressed = new KeyboardEvent("keydown", {
			key: "Escape",
			bubbles: true,
			cancelable: true,
		});
		const stop = vi.spyOn(pressed, "preventDefault");
		fireEvent(field, pressed);
		// Refused, so the browser does not close the dialog on the same key.
		expect(stop).toHaveBeenCalled();
		expect(within(modal).queryByRole("textbox", { name: ENGLISH.shareCopyByHand })).toBeNull();
		expect(screen.getByRole("dialog", { name: "By status" })).toBe(modal);
	});
});
