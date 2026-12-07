// The bundle reads each stylesheet as text, to add to the page it runs in.
declare module "*.css" {
	const text: string;
	export default text;
}
