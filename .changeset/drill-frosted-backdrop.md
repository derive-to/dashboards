---
"derive-dashboards": patch
---

The page behind an open drill is frosted: a 10px blur under a lighter grey (24%, was 38%), which fades in as the drill opens. A reader whose system asks for less transparency gets the old flat grey. A host that wants it flat sets `backdrop-filter: none` on `.dd-drill-modal::backdrop`.
