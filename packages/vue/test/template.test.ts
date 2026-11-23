import type { ViewState } from "@derive-to/dashboards-core";
import type { ViewChange } from "@derive-to/dashboards-react";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, shallowRef } from "vue";
import { Dashboard, DashboardList, DashboardsProvider } from "../src/index";
import { fakeClient, nothingAsked } from "./fake";
import { found } from "./mounted";

// The components as a Vue page writes them: in a template, with props and listeners in
// kebab case. Vue's compiler turns `@view-change` into the `onViewChange` prop React is given.

const open: (() => void)[] = [];
afterEach(() => {
	for (const unmount of open.splice(0)) unmount();
});

describe("in a template", () => {
	it("takes kebab-case props and listeners, and a bare boolean as true", async () => {
		const heard: [ViewState, ViewChange][] = [];
		const picked: string[] = [];
		const el = document.createElement("div");
		document.body.append(el);
		const app = createApp({
			components: { Dashboard, DashboardList, DashboardsProvider },
			setup() {
				const view = shallowRef<ViewState>({ picks: {} });
				return {
					client: fakeClient(nothingAsked(), undefined, true),
					view,
					onViewChange: (next: ViewState, change: ViewChange) => {
						heard.push([next, change]);
						view.value = next;
					},
					onOpen: (id: string) => {
						picked.push(id);
					},
				};
			},
			template: `
				<DashboardsProvider :client="client" locale="en-US" viewer-key="ada">
					<DashboardList current="default:overview" @open="onOpen" />
					<Dashboard
						id="default:overview"
						tiles="cards"
						:editable="false"
						:view="view"
						:link-dropped="['a filter']"
						@view-change="onViewChange"
					/>
				</DashboardsProvider>`,
		});
		app.mount(el);
		open.push(() => {
			app.unmount();
			el.remove();
		});
		await expect.poll(() => el.textContent).toContain("1,234");
		expect(found(el, ".dd-dashboard").dataset.tiles).toBe("cards");
		// `:editable="false"` reached React: this viewer may edit, and is offered no Edit.
		expect([...el.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Edit");
		// `:link-dropped` reached React, which says what the link could not carry.
		expect(el.textContent).toContain("a filter");
		const delivery = [...el.querySelectorAll<HTMLElement>("[role=tab]")].find(
			(tab) => tab.textContent === "Delivery",
		);
		delivery?.click();
		await expect.poll(() => heard).toEqual([[{ picks: {}, tab: "more" }, { history: "replace" }]]);
		found(el, '.dd-list-open[aria-label="Delivery"]').click();
		expect(picked).toEqual(["default:delivery"]);
	});
});
