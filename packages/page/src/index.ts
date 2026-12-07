// Data pages in the browser: `<dd-chart>` and `<dd-value>` drawn from the answers stored in the
// page, with no request. For a page that bundles its own; a page that does not loads
// `dist/page/page.global.js`, which calls `defineDataPage` with the kit's styles.

export { type DataPageOptions, defineDataPage } from "./elements";
export {
	CHART,
	type Filled,
	type StoredAnswer,
	type StoredAnswers,
	VALUE,
	type Working,
} from "./format";
export { ENGLISH_PAGE, type PageWords } from "./words";
