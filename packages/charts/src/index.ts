// What a user of the library needs: the eighteen kinds and their options, the picture they make
// and the functions that draw it and light a stop on it, measures and words, text measuring,
// and the theme. The pieces kinds are built from (scales, layouts, marks) are not exported,
// apart from what a renderer needs to light a hover stop, and the value axis's rule, which the
// Recharts kit draws its axis by.

export { timeBuckets } from "./data/buckets";
export { checkLocale, type MeasureStyle, measure, type Points } from "./data/format";
export { ChartInputError } from "./data/input-error";
// How two of one pair are refused, for the answer readers that check the same rule on an answer.
export {
	byPair,
	keyOf,
	type Named,
	type PairWords,
	pairKey,
	refuseTwins,
	type Twins,
} from "./data/rows";
export type {
	Bucket,
	Env,
	EventMark,
	Grain,
	Header,
	Measure,
	Reference,
	Series,
	TimeTable,
	TimeX,
	Tint,
	Toned,
	Value,
	ValueIn,
} from "./data/types";
export { ENGLISH, type Words } from "./data/words";
export { type AreaOptions, areaChart, areaDraws } from "./kinds/area";
export { type BarOptions, type BarRow, type BarSort, barChart } from "./kinds/bars";
export { type CalendarOptions, calendarChart } from "./kinds/calendar";
export { type ChordData, type ChordNode, type ChordOptions, chordChart } from "./kinds/chord";
export { type ColumnOptions, columnChart } from "./kinds/columns";
export { type CourseOptions, courseChart } from "./kinds/course";
export { type DensityOptions, densityChart } from "./kinds/density";
export {
	type DumbbellOptions,
	type DumbbellRow,
	type DumbbellSort,
	dumbbellChart,
} from "./kinds/dumbbell";
export {
	type FlowData,
	type FlowLink,
	type FlowNode,
	type FlowOptions,
	type FlowTone,
	flowChart,
} from "./kinds/flow";
export { FLOW_LINKS } from "./kinds/flow-data";
export { type FunnelOptions, type FunnelStep, funnelChart } from "./kinds/funnel";
export { type GridData, type GridOptions, gridChart } from "./kinds/grid";
export { type HistogramOptions, histogramChart } from "./kinds/histogram";
export {
	type IntervalOptions,
	type IntervalRow,
	type IntervalSort,
	intervalChart,
} from "./kinds/interval";
export { intervalIssue } from "./kinds/interval-data";
export { type LineOptions, lineChart } from "./kinds/line";
export { type LoomOptions, loomChart } from "./kinds/loom";
export { type MultiplesOptions, multiplesChart } from "./kinds/multiples";
export { type PartRow, type PartSort, type PartsOptions, partsChart } from "./kinds/parts";
export { type Progress, type ProgressOptions, progressChart } from "./kinds/progress";
// What a row of a chart of rows measures, for another kit that draws rows beside these.
export { ROW as ROW_SIZES } from "./kinds/row-chart";
export {
	type ScatterCorners,
	type ScatterFit,
	type ScatterNamed,
	type ScatterOptions,
	type ScatterPoint,
	scatterChart,
} from "./kinds/scatter";
export { type SlopeOptions, slopeChart } from "./kinds/slope";
export {
	type StackArrange,
	type StackData,
	type StackOptions,
	type StackPart,
	type StackRow,
	type StackSort,
	stackChart,
} from "./kinds/stack";
export { STACK_PAIRS, type StackPair, stackOf } from "./kinds/stack-rows";
export { type StatOptions, statChart } from "./kinds/stat";
export { type SwarmOptions, type SwarmPoint, swarmChart } from "./kinds/swarm";
export type { Naming, TimeNotes } from "./kinds/time-chart";
export { type TreemapOptions, type TreemapRow, treemapChart } from "./kinds/treemap";
export { type WaterfallOptions, type WaterfallStep, waterfallChart } from "./kinds/waterfall";
export type { Curve } from "./marks/lines";
export { heldNodes, litNodes } from "./marks/lit";
export { valueAxis } from "./scale/value";
export { nearestItem, nearestStop } from "./scene/nearest";
export { BAD, fillPaint, GOOD, INK, MUTED, OTHER, paintCss, RULE, SURFACE } from "./scene/paint";
// The rule for which addresses a picture is drawn from, for a renderer of its own.
export { pictureAllowed } from "./scene/picture";
export { renderNodes, renderSvg, type SvgOptions } from "./scene/svg";
// How a shaded mark's tint and the words on it are painted, for a renderer of its own.
export {
	isTint,
	TINT_WORDS_RULE,
	tintCss,
	tintPaint,
	WORDS_TURN,
	wordsOn,
} from "./scene/tint";
export { type Anchor, anchorOf, tipOutside, tipPlace } from "./scene/tip";
export type {
	Blend,
	Box,
	CircleNode,
	Corners,
	Fade,
	Fill,
	GroupNode,
	Hover,
	HoverColumn,
	HoverItem,
	HoverStop,
	ImageNode,
	LineNode,
	Paint,
	Part,
	PathNode,
	RectNode,
	Scene,
	SceneNode,
	Stripe,
	TextNode,
	TextRun,
	TintFill,
	UnseenRow,
} from "./scene/types";
export { type Font, type TextMeasurer, tableMeasure } from "./text/measure";
export { PALETTE, paintsOf, seriesPaint, THEMES } from "./theme";
