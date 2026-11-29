# Custom dashboard authoring UX

Review of Acme on the authoring stack through the suggestion prototype. The library packages and the React and Vue example built locally. The browser runs used Aside over loopback and fixture data. The database race check used a disposable PostgreSQL 16 instance with two independent connections.

[Visual evidence and Sol’s engineering handoff](https://derive.to/artifacts/what-derive-dashboards-should-take-from-openui-cw1ict23)

## Local results

| Case | Observed result |
| --- | --- |
| React Create, rename and add a task count | The new title took focus. Create and Apply used the same IDs after a proxy dropped their successful responses and sent a 503. Widget retry returned to the canvas with one widget. |
| Save and resume without the assistant | Vue opened the draft saved in React, published two versions, copied version 1, and restored version 1 as version 3. Copy and Restore both recovered with their first request IDs. |
| Read-only viewer | Grace opened the published dashboard. Ada’s private copy and create controls were absent. |
| Draft closes and reopens before a manual retry | The browser sent generation 3 on both attempts. The second request got a conflict after a synthetic editor reopened generation 4 at revision zero. |
| Parallel PostgreSQL writers | A late Start could not reset the first editor’s saved title. A paused Apply wrote zero commands after a separate connection closed and reopened the draft. A stale generation could not acknowledge an identical command ID. |
| Optional suggestions | Dismiss kept the new dashboard out of the list. A 503 after Create and Apply recovered one widget using the same command and widget IDs. The user published through Review. A separate run accepted a suggestion into a draft of an existing published dashboard. |
| Account boundary | Acme returned 409 when a proposal write named Ada and the authenticated cookie belonged to Hal. Grace had no suggestion entry. |

## Scoped UX score

**88/100** for the authoring surfaces. The dashboard workflow uses the repository’s Metabase and
Lightdash bar for clear editing and recovery. The score uses observed Acme evidence.

| Area | Points | Evidence |
| --- | --- | --- |
| Data and labels | 21/25 | The proposal identifies its fields. Fixture counts render with accessible chart labels. |
| Color and contrast | 14/15 | Checked pairs pass in light and dark. States have text labels. |
| Interaction | 13/15 | Keyboard flow, focus return, and an emulated touch pointer pass. |
| Accessibility tree | 8/10 | The accessible dialog, controls, and state announcements appear in the browser tree. |
| Responsive | 9/10 | Portrait phone and desktop fit, including a long multilingual title. |
| States | 9/10 | The run covered empty input, read-only access, partial save, retries, and stale drafts. |
| Spec claims | 14/15 | Manual and optional flows pass in the Acme fixture. Host deployment remains unverified. |

### Interaction and appearance

The suggestion panel fit at 375 and 1280 CSS pixels in light and dark. The phone layout had no horizontal scroll and the primary action was 44 px tall. A title with Japanese and Arabic text stayed intact. Keyboard input moved focus to the prompt and then to the preview. Escape returned focus to the trigger. The accessibility tree included a named dialog, input labels, the unsaved state, and the explicit acceptance action.

Contrast checks used the browser's computed colors and the repository's contrast script. The lowest checked text ratio was 5.51:1. The lowest checked field, focus or icon ratio against its tested background was 4.84:1. Preview and acceptance use words and actions for their distinct states. The new panel had no running animations. An emulated touch pointer opened the panel. The empty prompt kept Preview disabled.

Initial screenshots showed the panel at the top left because a reset removed its default margin. The final CSS centers it, with 14 px on each side at 375 px. The checked dialogs had equal side margins at both widths.

### Review and limits

Sol reviewed the stacked implementation for correctness, simplicity and genericness. He found that a visual retry could retain the revision but omit its draft generation. The editor now keeps both when its server advertises support. Sol confirmed the change against the diff and the browser trace. The older server contract still uses revision-only requests.

These checks cover the changed authoring surfaces and the Acme fixture. Physical touch hardware, a dedicated screen reader, a real model provider and deployment in a consuming host remain unverified. Full chart comparables and CI are outside this local report.
