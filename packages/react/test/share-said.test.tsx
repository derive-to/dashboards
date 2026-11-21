import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider, ENGLISH } from "../src/index";
import { fakeClient } from "./fake";
import { rule } from "./stylesheet";

afterEach(() => {
	cleanup();
	Reflect.deleteProperty(navigator, "clipboard");
});

// Share says "Link copied" for a few seconds. It said so in a line of text between the header's
// buttons, which pushed them along as it came and went. It is said by the button now, over the
// page, and moves nothing.

describe("what Share says", () => {
	it("is said by its button, out of the header's flow, so no button moves", async () => {
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText: () => Promise.resolve() },
		});
		const { container } = render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Share" }));
		const said = await screen.findByText(ENGLISH.linkCopied);
		expect(said.getAttribute("role")).toBe("status");
		// It hangs from the box its button is in.
		expect(said.closest(".dd-share")?.querySelector("button")?.textContent).toBe("Share");
		expect(container.querySelector(".dd-share")).not.toBeNull();
		expect(rule(".dd-share")).toContain("position: relative");
		expect(rule(".dd-share-said")).toContain("position: absolute");
	});
});
