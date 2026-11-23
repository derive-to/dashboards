# Example: Hoppscotch (team picked in the page; NestJS and Vue)

From an agent's install on Hoppscotch (MIT) during the November 2026 eval, scored 72/100 in round 1 and 78/100 in round 2.

**Customers and questions.** Teams share API collections and mock servers. "How many requests
has my team saved, in which collections, with which methods?", "How busy and how healthy are our
mock servers?"

**Access map.** The current team is picked in the page; every team query takes a `teamID` and
is guarded by a membership check (`team/guards/rest-team-member.guard.ts:39`). Every role reads
the team's data; EDITOR and OWNER change content; only OWNER changes team settings.

The page sends the team as a header; the backend controller runs the app's own JWT guard, then
the viewer checks membership with the app's own service:

```ts
private async viewer(request: Request): Promise<ViewerFor<typeof model> | null> {
	const user = this.signedIn.get(request); // set by the controller after JwtAuthGuard
	const teamID = request.headers.get("x-tenant");
	if (!user || !teamID) return null;
	const member = await this.teamService.getTeamMember(teamID, user.uid);
	if (!member) return null; // a team they do not belong to: no viewer at all
	return { id: user.uid, tenant: { team: teamID }, roles: [member.role] };
}

private can(viewer: Viewer, verb: Verb, resource: Resource): boolean {
	if (resource.kind === "source" || resource.kind === "member") return verb === "view";
	const roles = viewer.roles ?? [];
	if (verb === "view") return true;
	if (verb === "edit") return roles.includes("EDITOR") || roles.includes("OWNER");
	return roles.includes("OWNER");
}
```

**The page.** The app's own `TabsNav` switches between "Requests" and "Mock servers"; the
dashboards render in a React island inside a Vue page (`references/mounting.md`). The island was
written by hand: this install predates `derive-dashboards/vue`, which is that island as Vue
components.

**What the reviewer marked down, and how to do it better.**
- The comparison used all-time totals while the tiles show "last 30 days": compare each tile
  over its own window.
- Adding React to a Vue app was decided without asking: ask first, as phase 5 says.
- `DASHBOARDS_SECRET` was optional: fail at startup in production without it.
- Titles were English in an app that ships 34 locales: use the app's translations.
- It installed an old library version because of a release-age guard: say so in the PR.

**Round 2, what was still marked down.**
- Every tile was compared with hand-written SQL that copied the services' scoping, though
  `NestFactory.createApplicationContext(AppModule)` gives the app's own `TeamService` and
  collection services in a script: build the context and call them.
- Tailwind 3's preflight is unlayered and stripped the filter bar's padding ("SavedEach
  widget's own"): import `theme-unlayered.css` (`references/mounting.md`, Styles) and look at the
  bar on screen.
- Screenshots were dark only: take each in light and dark.
- The neighbour map left out the island, the composable and the Vue view it wrote.
