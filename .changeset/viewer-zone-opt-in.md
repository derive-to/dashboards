---
"derive-dashboards": minor
---

A viewer can switch to their own time zone, for themselves, where the host allows it (`time.viewerZone: true`): their requests carry the zone in `x-dashboards-zone` (`ZONE_HEADER`). The standard view stays one zone for everyone who opens a dashboard: its own, then `time.timezone`, then UTC.
