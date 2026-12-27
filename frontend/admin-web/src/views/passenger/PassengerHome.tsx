import type { Place } from "../../models/maps/geocoding";
import type { PassengerLocation } from "../../controllers/usePassengerLocation";
import type {
  Bus,
  NearbyBus,
  Profile,
  RouteDetail,
  ServiceFilter,
  Stop,
  TrackedBus,
} from "../../models/passenger";
import {
  usePassengerHomeController,
  useRouteDetailsController,
  useStopApproachingController,
  filters,
} from "../../controllers/passenger/PassengerHome";
import { Link } from "react-router-dom";
import {
  BusFront,
  ChevronRight,
  LoaderCircle,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { distanceLabel, errorMessage, timeAgo } from "../../models/passenger";
import { PassengerBrand, PassengerEmpty, PassengerModal } from "./PassengerUi";
import { PassengerMap } from "./PassengerMap";
export function PassengerHome({
  profile,
  location,
}: {
  profile: Profile;
  location: PassengerLocation;
}) {
  const {
    filter,
    setFilter,
    searchText,
    setSearchText,
    term,
    setTerm,
    selection,
    setSelection,
    focus,
    setFocus,
    now,
    searching,
    mapPosition,
    nearby,
    search,
    places,
    catalog,
    nearbyItems,
    filteredBuses,
    resultCount,
    filterPending,
    filterError,
    nearbyReady,
    chooseBus,
    choosePlace,
    useMyLocation,
  } = usePassengerHomeController({
    profile,
    location,
  });
  return (
    <main className="ps-home">
      <header className="ps-home-header">
        <div className="ps-topbar">
          <PassengerBrand />
          <Link
            to="/passenger/account"
            className="ps-account-button"
            aria-label="Open account"
            title={profile.full_name || "My account"}
          >
            <UserRound size={21} strokeWidth={1.8} aria-hidden="true" />
          </Link>
        </div>
        <form
          className="ps-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setTerm(searchText.trim());
          }}
        >
          <Search size={19} aria-hidden="true" />
          <label className="ps-sr-only" htmlFor="passenger-search">
            Search buses, routes or stops
          </label>
          <input
            id="passenger-search"
            type="search"
            placeholder="Where are you going?"
            value={searchText}
            maxLength={100}
            autoComplete="off"
            onChange={(event) => setSearchText(event.target.value)}
          />
          {searchText && (
            <button
              type="button"
              className="ps-icon-button"
              aria-label="Clear search"
              onClick={() => {
                setSearchText("");
                setTerm("");
              }}
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </form>
        <div className="ps-filters" role="group" aria-label="Bus service">
          {filters.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              className="ps-filter"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </header>

      {searching ? (
        <section
          className="ps-search-results"
          aria-label="Search results"
          aria-busy={search.isFetching || places.isFetching}
        >
          <div className="ps-section-heading">
            <h1>Find your route</h1>
            <span>Bus · route · stop · place</span>
          </div>
          {searchText.trim().length < 2 ? (
            <p className="ps-inline-note">
              Enter at least 2 characters to search.
            </p>
          ) : term !== searchText.trim() ? (
            <Loading text="Searching…" />
          ) : (
            <>
              {search.isPending && <Loading text="Searching the network…" />}
              {search.isError && (
                <Failure
                  message={errorMessage(search.error)}
                  onRetry={() => void search.refetch()}
                />
              )}
              {places.isError && (
                <p className="ps-inline-note">
                  Place search is unavailable right now. Network results are
                  still shown.
                </p>
              )}
              {filter !== "all" && (
                <p className="ps-inline-note">
                  The service filter applies to buses. Routes and stops are
                  shown for all services.
                </p>
              )}
              {resultCount === 0 && !search.isPending && !places.isPending && (
                <PassengerEmpty title="No matches found">
                  Try a different bus number, route, stop or place name.
                </PassengerEmpty>
              )}
              {!!places.data?.length && (
                <h2 className="ps-result-label">Places</h2>
              )}
              {places.data?.map((place) => (
                <button
                  type="button"
                  className="ps-result"
                  key={"place-" + place.id}
                  onClick={() => choosePlace(place)}
                >
                  <span className="ps-stop-icon">
                    <MapPin size={20} aria-hidden="true" />
                  </span>
                  <span className="ps-result-copy">
                    <strong>{place.name}</strong>
                    <small>{place.address}</small>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))}
              {!!search.data?.routes.length && (
                <h2 className="ps-result-label">Routes</h2>
              )}
              {search.data?.routes.map((route) => (
                <button
                  type="button"
                  className="ps-result"
                  key={route.id}
                  onClick={() =>
                    setSelection({
                      kind: "route",
                      id: route.id,
                    })
                  }
                >
                  <span className="ps-bus-icon">
                    <BusFront size={20} aria-hidden="true" />
                  </span>
                  <span className="ps-result-copy">
                    <strong>
                      {route.route_number} · {route.name}
                    </strong>
                    <small>
                      {route.origin} → {route.destination}
                    </small>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))}
              {!!filteredBuses.length && (
                <h2 className="ps-result-label">Buses</h2>
              )}
              {filteredBuses.map((bus) => (
                <button
                  type="button"
                  className="ps-result"
                  key={bus.id}
                  onClick={() =>
                    setSelection({
                      kind: "bus",
                      bus,
                    })
                  }
                >
                  <span className="ps-bus-icon">
                    <BusFront size={20} aria-hidden="true" />
                  </span>
                  <span className="ps-result-copy">
                    <strong>{bus.bus_number}</strong>
                    <small>{bus.operator || "Registered bus"}</small>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))}
              {!!search.data?.stops.length && (
                <h2 className="ps-result-label">Stops</h2>
              )}
              {search.data?.stops.map((stop) => (
                <button
                  type="button"
                  className="ps-result"
                  key={stop.id}
                  onClick={() =>
                    setSelection({
                      kind: "stop",
                      stop,
                    })
                  }
                >
                  <span className="ps-stop-icon">
                    <MapPin size={20} aria-hidden="true" />
                  </span>
                  <span className="ps-result-copy">
                    <strong>{stop.name}</strong>
                    <small>Registered stop</small>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))}
            </>
          )}
        </section>
      ) : (
        <>
          <section className="ps-map-area" aria-label="Bus map">
            <PassengerMap
              position={location.position}
              focus={focus}
              buses={nearbyReady ? nearbyItems : []}
              onSelectBus={chooseBus}
            />
            {focus && (
              <div className="ps-map-focus-note">
                <MapPin size={15} aria-hidden="true" />
                <span>
                  Buses near <strong>{focus.name}</strong>
                </span>
                <button
                  type="button"
                  className="ps-icon-button"
                  aria-label="Clear searched place"
                  onClick={() => setFocus(null)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            )}
            <button
              type="button"
              className="ps-locate-button"
              aria-label={
                location.locating ? "Finding your location" : "Use my location"
              }
              title="Use my location"
              disabled={location.locating}
              onClick={useMyLocation}
            >
              {location.locating ? (
                <LoaderCircle
                  className="ps-spin"
                  size={23}
                  aria-hidden="true"
                />
              ) : (
                <LocateFixed size={24} aria-hidden="true" />
              )}
            </button>
          </section>
          <section
            className="ps-nearby-sheet"
            aria-label="Nearby buses"
            aria-busy={nearby.isFetching || location.locating}
          >
            <div className="ps-sheet-handle" aria-hidden="true" />
            <div className="ps-section-heading">
              <h2>
                {nearbyReady
                  ? nearbyItems.length +
                    (nearbyItems.length === 1 ? " bus nearby" : " buses nearby")
                  : "Nearby buses"}
              </h2>
              <div className="ps-check-time">
                {nearbyReady && (
                  <span>Checked {timeAgo(nearby.dataUpdatedAt, now)}</span>
                )}
                {mapPosition && (
                  <button
                    type="button"
                    className="ps-icon-button"
                    aria-label="Refresh nearby buses"
                    disabled={nearby.isFetching}
                    onClick={() => {
                      void nearby.refetch();
                      if (filter !== "all") void catalog.refetch();
                    }}
                  >
                    <RefreshCw
                      size={15}
                      className={nearby.isFetching ? "ps-spin" : ""}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
            </div>
            {location.error && (
              <p className="ps-notice" role="alert">
                {location.error}
              </p>
            )}
            {!mapPosition ? (
              <div className="ps-location-prompt">
                <span className="ps-location-symbol" aria-hidden="true">
                  <LocateFixed size={22} />
                </span>
                <h2>
                  {location.locating
                    ? "Finding your location…"
                    : "Find buses around you"}
                </h2>
                <p>
                  Use your location or search a city or place to see buses
                  within 1.5 km of that point.
                </p>
                <button
                  type="button"
                  className="ps-button ps-button-primary"
                  disabled={location.locating}
                  onClick={useMyLocation}
                >
                  {location.locating ? (
                    <LoaderCircle
                      size={16}
                      className="ps-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <LocateFixed size={16} aria-hidden="true" />
                  )}
                  {location.locating ? "Locating…" : "Use my location"}
                </button>
              </div>
            ) : nearby.isPending || filterPending ? (
              <Loading text="Finding nearby buses…" />
            ) : nearby.isError || filterError ? (
              <Failure
                message={errorMessage(nearby.error || catalog.error)}
                onRetry={() => {
                  void nearby.refetch();
                  if (filter !== "all") void catalog.refetch();
                }}
              />
            ) : nearbyItems.length === 0 ? (
              <PassengerEmpty title="No buses nearby right now">
                {filter === "all"
                  ? "Buses will appear here when a nearby active trip shares its location."
                  : "No nearby buses are tagged as " +
                    filter +
                    ". Try All services or check again later."}
              </PassengerEmpty>
            ) : (
              <div className="ps-bus-list">
                {nearbyItems.map((item) => (
                  <button
                    key={item.bus.trip_id}
                    type="button"
                    className="ps-bus-card"
                    onClick={() => chooseBus(item)}
                  >
                    <span className="ps-bus-icon">
                      <BusFront size={23} aria-hidden="true" />
                    </span>
                    <span className="ps-bus-copy">
                      <span className="ps-bus-title">
                        <strong>{item.bus.route_number}</strong>
                        <ChevronRight size={13} aria-hidden="true" />
                        <span>{item.bus.route_name}</span>
                      </span>
                      <small>
                        {item.bus.bus_number} · {distanceLabel(item.distance_m)}
                      </small>
                      <small>
                        {item.bus.freshness === "stale" ? "Stale · " : ""}
                        Observed {timeAgo(item.bus.observed_at, now)}
                      </small>
                    </span>
                    <span className="ps-bus-end">
                      <span>ETA unavailable</span>
                      <ChevronRight size={17} aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      {selection && (
        <PassengerModal
          title={
            selection.kind === "route"
              ? "Route details"
              : selection.kind === "bus"
                ? "Bus details"
                : "Stop details"
          }
          onClose={() => setSelection(null)}
        >
          {selection.kind === "route" ? (
            <RouteDetails
              routeId={selection.id}
              profileId={profile.id}
              onSelectStop={(stop) => setSelection({ kind: "stop", stop })}
            />
          ) : selection.kind === "bus" ? (
            <div className="ps-dialog-body">
              <h3>{selection.bus.bus_number}</h3>
              <p>{selection.bus.operator || "Operator not specified"}</p>
              <p>
                Registered buses appear in nearby results when an active trip
                shares a recent location within your area.
              </p>
            </div>
          ) : (
            <StopApproachingDetails
              stop={selection.stop}
              profileId={profile.id}
              now={now}
            />
          )}
        </PassengerModal>
      )}
    </main>
  );
}
function Loading({ text }: { text: string }) {
  return (
    <p className="ps-loading" role="status">
      <LoaderCircle className="ps-spin" size={19} aria-hidden="true" />
      {text}
    </p>
  );
}
function Failure({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="ps-error" role="alert">
      <p>{message}</p>
      <button type="button" className="ps-button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
function RouteDetails({
  routeId,
  profileId,
  onSelectStop,
}: {
  routeId: string;
  profileId: string;
  onSelectStop: (stop: Stop) => void;
}) {
  const { route } = useRouteDetailsController({
    routeId,
    profileId,
  });
  if (route.isPending) return <Loading text="Loading route…" />;
  if (route.isError)
    return (
      <Failure
        message={errorMessage(route.error)}
        onRetry={() => void route.refetch()}
      />
    );
  const hasPath =
    route.data.has_geometry ?? Boolean(route.data.path && route.data.path.length >= 2);
  return (
    <div className="ps-dialog-body">
      <h3>
        {route.data.route_number} · {route.data.name}
      </h3>
      <p>
        {route.data.origin} → {route.data.destination} ({route.data.direction})
      </p>
      {!hasPath && (
        <p className="ps-notice" role="status">
          Route path geometry is not registered yet; only ordered stops are available.
        </p>
      )}
      <p className="ps-inline-note">
        Select a stop below to inspect approaching buses and conditional ETA.
      </p>
      {route.data.stops.length === 0 ? (
        <p>No stops have been added to this route yet.</p>
      ) : (
        <ol className="ps-route-stops">
          {[...route.data.stops]
            .sort((a, b) => a.sequence - b.sequence)
            .map((stop) => (
              <li key={stop.id}>
                <span aria-hidden="true" />
                <button
                  type="button"
                  className="ps-result"
                  onClick={() =>
                    onSelectStop({
                      id: stop.stop_id,
                      name: stop.stop_name,
                      latitude: stop.latitude,
                      longitude: stop.longitude,
                    })
                  }
                >
                  <span className="ps-result-copy">
                    <strong>{stop.stop_name}</strong>
                    <small>
                      Stop #{stop.sequence}
                      {!stop.stop_active ? " · Currently inactive" : ""}
                    </small>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
        </ol>
      )}
    </div>
  );
}
function formatEtaMinutes(seconds: number | null) {
  if (seconds == null || !Number.isFinite(seconds)) return "ETA unavailable";
  const mins = Math.max(1, Math.round(seconds / 60));
  return `~${mins} min`;
}
function StopApproachingDetails({
  stop,
  profileId,
  now,
}: {
  stop: Stop;
  profileId: string;
  now: number;
}) {
  const { approaching } = useStopApproachingController({
    stopId: stop.id,
    profileId,
  });
  if (approaching.isPending)
    return <Loading text="Checking buses for this stop…" />;
  if (approaching.isError)
    return (
      <Failure
        message={errorMessage(approaching.error)}
        onRetry={() => void approaching.refetch()}
      />
    );
  const items = approaching.data.buses;
  return (
    <div className="ps-dialog-body">
      <h3>{approaching.data.stop_name}</h3>
      {items.length === 0 ? (
        <PassengerEmpty title="No active buses on routes serving this stop">
          Active trips serving this stop will appear here with observed times.
        </PassengerEmpty>
      ) : (
        <div className="ps-bus-list">
          {items.map((item) => (
            <div key={item.bus.trip_id} className="ps-bus-card">
              <span className="ps-bus-icon">
                <BusFront size={20} aria-hidden="true" />
              </span>
              <span className="ps-bus-copy">
                <span className="ps-bus-title">
                  <strong>{item.bus.route_number}</strong>
                  <span>{item.bus.route_name}</span>
                </span>
                <small>
                  {item.bus.bus_number} · {item.route_direction} ·{" "}
                  {item.approach_status === "approaching"
                    ? `Approaching${item.remaining_distance_m != null ? ` (${distanceLabel(item.remaining_distance_m)})` : ""}`
                    : item.approach_status === "passed"
                      ? "Passed stop"
                      : "Status unknown"}
                </small>
                <small>
                  {item.bus.observed_at
                    ? `Observed ${timeAgo(item.bus.observed_at, now)} (${item.bus.freshness})`
                    : "No location observed yet"}
                </small>
                {!item.eta.available && item.eta.note && (
                  <small>{item.eta.note}</small>
                )}
              </span>
              <span className="ps-bus-end">
                <span>
                  {item.eta.available
                    ? formatEtaMinutes(item.eta.eta_seconds)
                    : "ETA unavailable"}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
