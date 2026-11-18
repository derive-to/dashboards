import type { ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fileName } from "../src/export/download";
import { DashboardsProvider } from "../src/index";
import { Tile } from "../src/Tile";
import { fakeClient, receipt } from "./fake";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

// The file a tile's CSV button saves: its name, its bytes and its type, and that a provider
// can leave the button out.

const reason: ResultColumn = { id: "d1", role: "dimension", label: "Reason", type: "string" };
const sessions: ResultColumn = { id: "m1", role: "measure", label: "Sessions", type: "int" };

describe("the file a tile's answer is saved as", () => {
	it.each([
		["Revenue / plan: Q3?", "Revenue plan Q3.csv"],
		["  Sessions,   by week  ", "Sessions, by week.csv"],
		["Umsatz für März", "Umsatz für März.csv"],
		["राजस्व (Q1) & 'net'", "राजस्व (Q1) & 'net'.csv"],
		["Cafe\u0301 sales", "Café sales.csv"],
		["///", "data.csv"],
		["...", "data.csv"],
		[".hidden report.", "hidden report.csv"],
		["a".repeat(400), `${"a".repeat(120)}.csv`],
		["CON", "_CON.csv"],
		["lpt1", "_lpt1.csv"],
		["Console", "Console.csv"],
		["nul.tar", "_nul.tar.csv"],
		["Aux. costs", "_Aux. costs.csv"],
		["COM¹", "_COM¹.csv"],
		// A CJK character is three bytes: eighty of them are the 240 a name keeps.
		["収".repeat(120), `${"収".repeat(80)}.csv`],
		[`${"a".repeat(119)}👩‍👩‍👧 family`, `${"a".repeat(119)}👩‍👩‍👧.csv`],
	])("is named by its title, without what a file system refuses: %s", (title, name) => {
		expect(fileName(title, "csv")).toBe(name);
	});
});

/** A tile of one answer, in a provider that offers CSV or not. */
function tile(csv?: boolean) {
	const answer = { columns: [reason, sessions], rows: [["Pro", 3]] };
	return render(
		<DashboardsProvider client={fakeClient([])} {...(csv === undefined ? {} : { csv })}>
			<Tile
				widgetId="w"
				widget={{ kind: "table", title: "By reason", queries: {} }}
				loading={false}
				result={{ widgetId: "w", ...answer, status: "complete", receipt }}
			/>
		</DashboardsProvider>,
	);
}

/** What the browser was handed to save: each file's name, and the blob behind its address. */
function savedFiles() {
	const blobs: Blob[] = [];
	const saved: { name: string; href: string }[] = [];
	vi.spyOn(URL, "createObjectURL").mockImplementation((held) => {
		if (held instanceof Blob) blobs.push(held);
		return "blob:tile";
	});
	vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {
		// Nothing to free: the address was never made.
	});
	vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click(
		this: HTMLAnchorElement,
	) {
		saved.push({ name: this.download, href: this.href });
	});
	return { blobs, saved };
}

/** A blob's type and its bytes as text, a byte order mark kept as the character it is. */
async function fileOf(blob: Blob | undefined) {
	if (blob === undefined) return "no file";
	const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await blob.arrayBuffer());
	return { type: blob.type, text };
}

describe("a tile's CSV button", () => {
	it("saves the tile's answer as a UTF-8 CSV file named by its title, led by a byte order mark", async () => {
		const { blobs, saved } = savedFiles();
		tile();
		fireEvent.click(screen.getByRole("button", { name: "Download By reason as CSV" }));
		expect(saved).toEqual([{ name: "By reason.csv", href: "blob:tile" }]);
		expect(blobs).toHaveLength(1);
		expect(await fileOf(blobs[0])).toEqual({
			type: "text/csv;charset=utf-8",
			text: "\uFEFFReason,Sessions\r\nPro,3\r\n",
		});
	});

	it("is not drawn where the provider turns it off", () => {
		tile(false);
		expect(screen.queryByRole("button", { name: "Download By reason as CSV" })).toBeNull();
	});
});
