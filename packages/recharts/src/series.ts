// The way from an answer to any chart kit's series lives in the React entry, which needs no
// chart kit; this entry re-exports it.
export {
	type Drawn,
	OTHER_KEY,
	type Point,
	rowAt,
	type Series,
	toSeries,
} from "@derive-to/dashboards-react";
