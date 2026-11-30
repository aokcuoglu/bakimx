// First path segments that belong to the authenticated app (app.bakimx.com).
//
// #1158: the landing host (bakimx.com) used to 301 EVERY non-public path to the
// app host, which then 307'd anonymous visitors to /login (noindex). Old links
// and typos therefore looked like "redirect + noindex" to Google (Soft 404)
// instead of a real 404. Now the landing host only forwards paths whose first
// segment is listed here; anything else falls through to Next's not-found page
// with HTTP 404.
//
// `src/lib/app-route-segments.test.ts` keeps this list in sync with the
// filesystem: a new routed directory under `src/app/(app)` (or a new root-level
// app directory) that is not listed here fails the test.
export const APP_ROUTE_SEGMENTS: ReadonlySet<string> = new Set([
  // src/app/(app)/*
  "account",
  "analytics",
  "appointments",
  "bakimx-orders",
  "billing",
  "calendar",
  "cash",
  "cashbox",
  "communications",
  "customers",
  "dashboard",
  "inventory",
  "orders",
  "parts",
  "purchases",
  "quotes",
  "reminders",
  "reports",
  "settings",
  "smart-capture",
  "suppliers",
  "technician",
  "vehicles",
  "workshop",
  // root-level app surface (src/app/*)
  "admin",
  "checkout",
  "onboarding",
])

/** True when the first path segment is an app route (`/admin-login` and `/ordersxyz` are not). */
export function isKnownAppPath(pathname: string): boolean {
  const segment = pathname.split("/")[1] ?? ""
  return APP_ROUTE_SEGMENTS.has(segment)
}
