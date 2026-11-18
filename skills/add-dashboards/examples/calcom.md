# Example: cal.com (the customer is one person)

From an agent's install on cal.com (MIT) during the November 2026 eval, scored 63/100.

**Customers and questions.** In this edition each person runs their own bookings. "How many
bookings, hours and no-shows this month?", "Which event types are booked most?", "How many are
still unconfirmed?"

**Access map.** The bookings list scopes to `Booking.userId = me`
(`get.handler.ts:221`); event types are the person's own. The session comes from the same
helper the app's pages call.

```ts
// The same session helper the app's own pages call.
async function viewer(): Promise<DashboardsViewer | null> {
	const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
	const userId = session?.user?.id;
	if (!userId) return null;
	return { id: String(userId), tenant: { user: String(userId) }, roles: [] };
}

const secret = process.env.DASHBOARDS_SECRET;
if (!secret && process.env.NODE_ENV === "production") {
	throw new Error("DASHBOARDS_SECRET is required in production");
}
```

Statuses read in the app's own words, taken from its `common.json`; dashboards switch with the
app's `ToggleGroup`; the nav entry sits after Bookings and is translated by `NavigationItem`.

**What the reviewer marked down, and how to do it better.**
- The comparison re-implemented the bookings query instead of calling `getBookings`: call the
  app's own function, so the proof covers its scoping.
- The page was never rendered, so the React version mismatch went unchecked: the proof is not
  done without screenshots.
- Weeks were grouped in UTC for people in other zones: ask, and set the dashboard's zone.
- "Accepted" was a count where a rate was meant.
