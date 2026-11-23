import { type Component, createApp, type VNode } from "vue";

/**
 * A Vue app on the page that draws what `render` returns, again whenever a ref it reads
 * changes. `errors` holds what the app caught; `unmount` takes the app and its element away.
 */
export function mount(render: () => VNode) {
	const el = document.createElement("div");
	document.body.append(el);
	const root: Component = { render };
	const app = createApp(root);
	const errors: unknown[] = [];
	app.config.errorHandler = (error) => {
		errors.push(error);
	};
	app.config.warnHandler = () => {};
	app.mount(el);
	return {
		el,
		errors,
		unmount: () => {
			app.unmount();
			el.remove();
		},
	};
}

/** The one element a selector finds under a root; a test that expects it fails without it. */
export function found(root: ParentNode, selector: string): HTMLElement {
	const el = root.querySelector<HTMLElement>(selector);
	if (el === null) throw new Error(`Nothing matches ${selector}`);
	return el;
}
