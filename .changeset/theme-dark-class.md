---
"derive-dashboards": patch
---

Dashboards follow an app's dark mode when it is `class="dark"` on `<html>` (next-themes, shadcn, Tailwind's class strategy), as well as `data-theme="dark"`. Before, such an app showed white tiles and a near-invisible title on its dark pages; `data-theme="light"` still keeps them light.
