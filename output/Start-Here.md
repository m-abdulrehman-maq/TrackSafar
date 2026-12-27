# TrackSafar | Five minutes before the viva

[Practice questions and search the code guide](TrackSafar-Study.html) · [Read the complete PDF](pdf/TrackSafar-Viva-Guide.pdf) · [Review all directories on one sheet](pdf/TrackSafar-Directory-Map.pdf)

## 1. Say this aloud

> TrackSafar is a Lahore public transport web app. Passengers find buses and routes, drivers report positions during trips, and admins manage the fleet. We use one React app with three role-specific areas and a FastAPI backend. FastAPI checks input and permissions. Service functions enforce rules. SQLAlchemy maps our Python classes to a relational database. We use SQLite locally. Drivers send GPS readings over HTTP. Passengers poll for nearby buses, and the admin Trips screen also listens for WebSocket events.

## 2. Explain a complete API call

**An admin adds bus TS-42 with 40 seats.** Follow these links in order.

1. The [Buses view](../frontend/admin-web/src/views/buses/BusesPage.jsx) renders the form. [submit](../frontend/admin-web/src/controllers/buses/BusesPage.jsx) prevents a page reload, trims the number, converts capacity to a number and calls `saveMutation.mutate`.
2. With no editing ID it calls `post("/admin/buses", body)`. With an ID it uses PATCH. [api.js](../frontend/admin-web/src/models/api.js) uses `fetch`, adds the bearer token and sends JSON to `POST /api/v1/admin/buses`. In development Vite normally forwards port 5173 to 8000.
3. [main.py](../backend/app/main.py) mounts the [router](../backend/app/controllers/router.py). [admin_routes.py](../backend/app/controllers/admin_routes.py) declares the endpoint. FastAPI resolves the administrator and database dependencies and validates [BusCreate](../backend/app/views/catalog.py). If supplied, capacity must be 1 to 300.
4. [catalog.create_bus](../backend/app/models/services/catalog.py) checks for duplicates, builds a [Bus](../backend/app/models/__init__.py), adds and flushes it, records an audit event, commits and refreshes it.
5. `BusOut` defines the JSON response. **201 Created** reaches the browser. React Query invalidates the bus list and the visible table reloads.

**Memory cue** — Form → hook → fetch → FastAPI → service → ORM → database → JSON → refreshed screen.

## 3. Give short, precise answers

| Examiner asks | Answer to say |
|---|---|
| FastAPI or Uvicorn? | FastAPI is the Python web framework. Uvicorn is the ASGI server that runs the app. Pydantic validates and shapes data. |
| What is ORM? | Object-relational mapping lets me work with rows as Python objects. SQLAlchemy maps the class `Bus` to the table `buses`. An instance represents one bus. |
| Why three bus classes? | `BusCreate` is the request, `Bus` is the persistent entity, and `BusOut` is the response. The response can include a computed field such as `has_active_trip`. |
| What is Depends? | FastAPI calls a dependency and injects its result. [get_db](../backend/app/models/database.py) yields an async session. [current_principal](../backend/app/auth/dependencies.py) gets the authenticated identity. |
| Why async? | While one request awaits database or network I/O, the event loop can run other work. CPU-heavy code still takes time. |
| Authentication or authorization? | Dev login checks a bcrypt password hash and issues a signed JWT. The server verifies the token and loads the active profile. Its stored role determines access. |
| Flush, commit, refresh? | Flush sends pending SQL inside the current transaction. Commit makes the transaction durable. Refresh reads the saved row back. Rollback cancels uncommitted work. |
| Assignment or trip? | An assignment links a driver, bus and route. A trip is one actual run on it. Ending a trip leaves the assignment in place. |
| How do routes use stops? | `route_stops` joins routes to stops and stores sequence. Two routes can share the same stop at different positions. |
| HTTP codes? | 200 success, 201 created, 401 missing or invalid login, 403 wrong role, 404 missing item, 409 state conflict, 422 invalid input. |

## 4. Draw tracking in 30 seconds

```text
Driver + bus + route  ->  Assignment  ->  Trip  ->  0 or 1 current position
                                             |
                     POST /api/v1/driver/trips/{trip_id}/location
                                             |
                   validate owner, active trip, time and sequence
                                             |
                    commit latest point, then publish if connected
                            /                                \
     Passenger GET /api/v1/tracking/nearby          Admin Trips /ws/tracking
     every 5 s when enabled, 1,500 m radius        initial GET plus events
```

[ops.py](../backend/app/models/services/ops.py) computes straight-line surface distance with Haversine. A 150-second-old sample may be accepted but is already stale. The intake limit is 300 seconds, the fresh limit is 120 seconds, and the future allowance is 60 seconds. Nearby skips missing and stale positions. The driver uses GPS callbacks, with no fixed five-second upload timer.

**If challenged** — The development app tries to seed demo data. A seeded position ages. ETA is switched off and its provisional math measures to the path end. Supabase/PostgreSQL is a deployment target. There is no separate native mobile app here.

**Demo tip** — Show the admin Trips screen, the catalog search and a bus request first. The driver Network screen reads an array as if it contained a `.buses` property. The driver Alerts tab requests `/driver/alerts` while the backend serves `/me/alerts`. These two screens can look empty even when records exist.

## 5. Point to the code

- **Browser** — [main.jsx](../frontend/admin-web/src/main.jsx) → [App.jsx](../frontend/admin-web/src/App.jsx) → views draw, controllers react, models fetch.
- **Server** — [main.py](../backend/app/main.py) → controllers route, views validate, models query and enforce rules. Remember the five services as people, catalog, operations, alerts and audit.
- **Data** — [database.py](../backend/app/models/database.py) opens sessions, [models](../backend/app/models/__init__.py) describe tables, [queries.py](../backend/app/models/queries.py) reads them. The [SQL migration](../database/supabase/migrations/0001_initial_schema.sql) describes the PostgreSQL target.
- **Proof** — [backend tests](../backend/tests/test_mvc.py) and [browser-side tests](../frontend/admin-web/tests/mvc.test.jsx). With the backend running, open [health](http://127.0.0.1:8000/api/health) and [Swagger UI](http://127.0.0.1:8000/api/docs). Show an authenticated request in the browser Network panel with the token hidden.

**Final drill** — Close the notes. Explain adding a bus, then explain why an active bus can disappear from the passenger view. Give one file, one rule and one failure case for each.
