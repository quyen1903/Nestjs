# Ecommerce Web

Next.js App Router frontend for the ecommerce SaaS backend.

## Run

```bash
pnpm --filter @ecommerce/web dev
```

The app reads `NEXT_PUBLIC_API_BASE_URL` when real backend calls are enabled.
If the API is unavailable or a route is not wired yet, feature clients return
synthetic demo data from `api/mock-data.ts`.

Authentication is the exception: mock sessions are used only in explicit mock
mode. Live login and registration fail closed when the API rejects a request,
and dashboard routes require an in-memory `SHOP` or `ADMIN` session. The access
token is never persisted: after a reload the session is restored through
`POST /auth/refresh`, which reads an HttpOnly, SameSite=Strict refresh cookie.
Web and API must therefore be served from the same site.

## API Boundary

UI components do not import mock data directly. Data flows through typed clients
in `api/`, then through TanStack Query hooks in `features/*/api`.

## Cart

In live mode the cart comes from `/cart` and belongs to a customer (`USER`)
account. Guests are sent to login and then back to the page they were on; shop
accounts cannot shop. Cart items are identified by SKU id, and the API reads
name, price, and shop from its own data. Checkout does not place live orders yet.
Quantity clicks are merged: only the last quantity is sent, 400 ms after the
last click or when the page is left.

## Organization Context

Dashboard requests carry an organization context through the API layer. The
frontend context is a routing and UX guard only; backend authorization remains
the source of truth.
