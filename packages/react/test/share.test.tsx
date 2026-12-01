import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsProvider, ENGLISH } from "../src/index";
import { fakeClient } from "./fake";
import { rule, theme } from "./stylesheet";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	Reflect.deleteProperty(navigator, "clipboard");
});

// Where the clipboard is refused (an iframe without clipboard-write, plain http), Share showed
// the link in the note that hangs under its button, until the next press. On a phone that note
// sat over the filter bar, and nothing closed it: the chip under it could not be pressed.

const LINK = "https://app.example/analytics?tab=main&f.priority=high";

function clipboard(writeText: () => Promise<void>) {
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

async function pressShare() {
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Dashboard id="default:acme" linkFor={() => LINK} />
		</DashboardsProvider>,
	);
	const share = await screen.findByRole("button", { name: ENGLISH.share });
	fireEvent.click(share);
	return share;
}

/** Shares with the clipboard refused: the panel to copy the link by hand opens. */
async function refused() {
	clipboard(() => Promise.reject(new DOMException("Denied", "NotAllowedError")));
	const share = await pressShare();
	const field = await screen.findByRole<HTMLInputElement>("textbox", {
		name: ENGLISH.shareCopyByHand,
	});
	return { share, field };
}

const panel = () => screen.queryByRole("group", { name: ENGLISH.shareCopyByHand });

describe("Share where the clipboard is refused", () => {
	it("opens a panel with the link in a read-only field, focused and selected", async () => {
		const { field } = await refused();
		expect(field.value).toBe(LINK);
		expect(field.readOnly).toBe(true);
		expect(document.activeElement).toBe(field);
		expect([field.selectionStart, field.selectionEnd]).toEqual([0, LINK.length]);
		expect(panel()?.textContent).toContain(ENGLISH.shareCopyByHand);
		// The note that hangs under the button says nothing meanwhile: the panel says it.
		expect(document.querySelector(".dd-share-said")?.textContent).toBe("");
	});

	it("closes on Escape, giving focus back to Share", async () => {
		const { share, field } = await refused();
		fireEvent.keyDown(field, { key: "Escape" });
		expect(panel()).toBeNull();
		expect(document.activeElement).toBe(share);
	});

	it("closes on its close button, giving focus back to Share", async () => {
		const { share } = await refused();
		fireEvent.click(screen.getByRole("button", { name: ENGLISH.close }));
		expect(panel()).toBeNull();
		expect(document.activeElement).toBe(share);
	});

	it("closes on a press outside it, and stays open on a press inside it", async () => {
		const { field } = await refused();
		fireEvent.pointerDown(field);
		expect(panel()).not.toBeNull();
		fireEvent.pointerDown(document.body);
		expect(panel()).toBeNull();
	});
});

/**
 * Presses outside the panel in the turn it is drawn in: a mutation observer hears the page
 * change before anything React left for later has run.
 */
function pressAsDrawn(): Promise<void> {
	return new Promise((resolve) => {
		const watch = new MutationObserver(() => {
			if (panel() === null) return;
			watch.disconnect();
			fireEvent.pointerDown(document.body);
			resolve();
		});
		watch.observe(document.body, { childList: true, subtree: true });
	});
}

describe("Share's copy-by-hand panel, the moment it is drawn", () => {
	it("hears a press outside it already: it listens as it is drawn, not a moment after", async () => {
		clipboard(() => Promise.reject(new DOMException("Denied", "NotAllowedError")));
		const pressed = pressAsDrawn();
		await pressShare();
		await pressed;
		expect(panel()).toBeNull();
	});
});

/** A button on the page that is neither Share nor in its panel. */
const outsideOf = (share: HTMLElement) =>
	screen.getAllByRole("button").find((b) => b !== share && panel()?.contains(b) !== true);

describe("Share's copy-by-hand panel as focus and presses move", () => {
	it("closes when focus leaves it for something outside, and stays open as focus moves inside it", async () => {
		const { share, field } = await refused();
		const close = screen.getByRole("button", { name: ENGLISH.close });
		act(() => {
			close.focus();
		});
		expect(document.activeElement).toBe(close);
		expect(panel()).not.toBeNull();
		const outside = outsideOf(share);
		expect(outside).toBeDefined();
		act(() => {
			outside?.focus();
		});
		expect(document.activeElement).toBe(outside);
		expect(panel()).toBeNull();
		// Focus stays where the viewer put it, not back on Share.
		expect(document.activeElement).not.toBe(share);
		expect(document.activeElement).not.toBe(field);
	});

	it("selects the link from its end back to its start, so the start of the link is what shows", async () => {
		const scrolled: number[] = [];
		Object.defineProperty(HTMLInputElement.prototype, "scrollLeft", {
			configurable: true,
			get: () => 0,
			set: (value: number) => {
				scrolled.push(value);
			},
		});
		try {
			const { field } = await refused();
			expect([field.selectionStart, field.selectionEnd]).toEqual([0, LINK.length]);
			expect(field.selectionDirection).toBe("backward");
			expect(scrolled.at(-1)).toBe(0);
		} finally {
			Reflect.deleteProperty(HTMLInputElement.prototype, "scrollLeft");
		}
	});

	it("closes on a press of Share while it is open, and stays closed", async () => {
		const { share } = await refused();
		fireEvent.pointerDown(share);
		share.focus();
		fireEvent.click(share);
		await act(() => Promise.resolve());
		expect(panel()).toBeNull();
		expect(document.activeElement).toBe(share);
	});
});

describe("Share where the clipboard takes the link", () => {
	it("says Link copied, which goes by itself", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		clipboard(() => Promise.resolve());
		await pressShare();
		expect(await screen.findByText(ENGLISH.linkCopied)).toBeTruthy();
		expect(panel()).toBeNull();
		await act(() => vi.advanceTimersByTimeAsync(4_100));
		expect(screen.queryByText(ENGLISH.linkCopied)).toBeNull();
	});
});

/** The rules of the phone-width block that places Share's note and panel. */
const phone = () => {
	const at = theme.indexOf("@media (max-width: 720px) {\n\t\t.dd-share-said");
	return at === -1 ? "" : theme.slice(at, theme.indexOf("\n\t}", at));
};

describe("Share's note and panel on the page", () => {
	it("lets a press through the note, so it never blocks what is under it", () => {
		expect(rule(".dd-share-said")).toContain("pointer-events: none");
	});

	it("keep inside the page's gutter on a phone, off the filter row", () => {
		const block = phone();
		expect(block).toMatch(/\.dd-share-said,\n\t\t\.dd-share-panel \{[^}]*position: fixed/u);
		expect(block).toContain("inset-inline: 16px");
		expect(block).toContain("inset-block-end: 16px");
	});

	it("keep the panel inside the gutter on a wide screen too", () => {
		expect(rule(".dd-share-panel")).toContain("max-width: calc(100vw - 32px)");
	});
});
