---
"derive-dashboards": patch
---

Escape in a part of the widget builder edited in place (Formula, a calculation, a measure, a group's cut, a filter condition) closes that part alone, and focus goes back to what opened it. When a search in a section closes, focus goes back to that section's Add, not to its name. Such an editor, and a picker, say `data-dd-editor`: a host whose own dialog closes on Escape can keep it open when the key's target is inside one.
