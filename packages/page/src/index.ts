// Data pages in the browser: `<dd-chart>` and `<dd-value>` drawn from the answers stored in the
// page, with no request; or, on a live page, from what its host answers as it opens. For a page
// that bundles its own; a page that does not loads `dist/page/page.global.js`, which calls
// `defineDataPage` with the kit's styles.

export { type DataPageOptions, defineDataPage } from "./elements";
export {
	type AnswerPage,
	type AskedElement,
	CHART,
	type Filled,
	type PageAnswer,
	type PageAnswers,
	type PageQuestions,
	type StoredAnswer,
	type StoredAnswers,
	VALUE,
	type Working,
} from "./format";
export { type HostLook, hostLook } from "./look";
export { ENGLISH_PAGE, type PageWords } from "./words";
