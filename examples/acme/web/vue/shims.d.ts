// For tools that read TypeScript and not Vue files (tsc, the linter): a `.vue` file is a
// component. vue-tsc reads the file itself, and checks its template against the real props.
declare module "*.vue" {
	import type { DefineComponent } from "vue";

	const component: DefineComponent;
	export default component;
}
