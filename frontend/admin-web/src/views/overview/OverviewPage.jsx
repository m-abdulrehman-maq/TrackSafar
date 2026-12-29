import { useOverviewPageController } from "../../controllers/overview/OverviewPage";
import {
  Activity,
  Bus,
  MapPin,
  RefreshCw,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { formatTime } from "../format";
import {
  Badge,
  Banner,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  PageHeader,
} from "../components/ui/Display";
import { Table, Td, Tr, TableState } from "../components/ui/Table";
import { Button } from "../components/ui/Button";
import { SkeletonStat, SkeletonCard } from "../components/ui/Skeleton";
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
} from "@vis.gl/react-google-maps";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { GOOGLE_MAPS_API_KEY } from "../../models/maps/googleMaps";
import { useEffect, useMemo, useRef, useState } from "react";
function StatCard({ icon: Icon, label, value, hint, tone = "brand" }) {
  const tones = {
    brand: "bg-brand-100 text-brand-700",
    warning: "bg-warning-soft text-warning",
    neutral: "bg-surface-muted text-ink",
  };
  return (
    <div className="rounded-[--radius-card] border border-border bg-white p-4">
      <div className="flex items-center justify-between">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-[--radius-control] ${tones[tone]}`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-ink">
        {value}
      </p>
      <p className="mt-0.5 text-xs font-medium text-ink-muted">{label}</p>
      {hint && <p className="mt-1 text-[11px] text-ink-faint">{hint}</p>}
    </div>
  );
}
function FleetMap({ buses, onUnavailable }) {
  const apiStatus = useApiLoadingStatus();
  const map = useMap();
  const fittedRef = useRef(false);
  const points = useMemo(
    () =>
      buses.flatMap((bus) =>
        bus.latitude == null || bus.longitude == null
          ? []
          : [{ lat: bus.latitude, lng: bus.longitude }],
      ),
    [buses],
  );
  useEffect(() => {
    if (
      apiStatus === APILoadingStatus.FAILED ||
      apiStatus === APILoadingStatus.AUTH_FAILURE
    ) {
      onUnavailable();
    }
  }, [apiStatus, onUnavailable]);
  useEffect(() => {
    if (!map || !points.length || fittedRef.current) return;
    fittedRef.current = true;
    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(13);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    points.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, 48);
  }, [map, points]);
  return (
    <GoogleMap
      defaultCenter={{ lat: 31.5204, lng: 74.3587 }}
      defaultZoom={11}
      mapId="DEMO_MAP_ID"
      gestureHandling="greedy"
      clickableIcons={false}
      fullscreenControl={false}
      mapTypeControl={false}
      streetViewControl={false}
      className="h-full min-h-64 w-full"
    >
      {buses.map((bus) =>
        bus.latitude == null || bus.longitude == null ? null : (
          <AdvancedMarker
            key={bus.trip_id}
            position={{ lat: bus.latitude, lng: bus.longitude }}
            title={`${bus.route_number} · ${bus.bus_number}`}
          >
            <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-brand-700 text-[10px] font-bold text-white shadow-md">
              {bus.route_number}
            </span>
          </AdvancedMarker>
        ),
      )}
    </GoogleMap>
  );
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char] ?? char;
  });
}

function AdminFleetLeafletMap({ buses }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef(new Map());
  const fittedRef = useRef(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [31.5204, 74.3587],
      zoom: 11,
      zoomControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapRef.current = map;
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0);
    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const points = [];
    const seen = new Set();

    for (const bus of buses) {
      if (bus.latitude == null || bus.longitude == null) continue;
      const latlng = [bus.latitude, bus.longitude];
      points.push(latlng);
      seen.add(bus.trip_id);

      const label = String(bus.route_number || bus.bus_number || "Bus");
      const title = `${bus.route_number || "Route"} · ${bus.bus_number || "Bus"}`;
      let marker = markersRef.current.get(bus.trip_id);

      if (!marker) {
        const icon = L.divIcon({
          className: "",
          html: `<span style="display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#0f766e;color:#fff;font-size:10px;font-weight:700;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.25)">${escapeHtml(label)}</span>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });
        marker = L.marker(latlng, { icon, title, keyboard: true })
          .addTo(map)
          .bindTooltip(escapeHtml(title));
        markersRef.current.set(bus.trip_id, marker);
      } else {
        marker.setLatLng(latlng);
        marker.setTooltipContent(escapeHtml(title));
      }
    }

    for (const [tripId, marker] of markersRef.current) {
      if (seen.has(tripId)) continue;
      marker.remove();
      markersRef.current.delete(tripId);
    }

    if (!fittedRef.current && points.length > 0) {
      fittedRef.current = true;
      if (points.length === 1) {
        map.setView(points[0], 14);
      } else {
        map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 15 });
      }
    }
  }, [buses]);

  return (
    <div
      ref={containerRef}
      className="min-h-64 w-full rounded-[--radius-control]"
      style={{ minHeight: "16rem" }}
      role="region"
      aria-label="Live fleet map"
    />
  );
}

function FleetMapPanel({ buses }) {
  const [useLeaflet, setUseLeaflet] = useState(!GOOGLE_MAPS_API_KEY);

  if (useLeaflet) {
    return <AdminFleetLeafletMap buses={buses} />;
  }

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={["marker"]}
      onError={() => setUseLeaflet(true)}
    >
      <FleetMap buses={buses} onUnavailable={() => setUseLeaflet(true)} />
    </APIProvider>
  );
}
export function OverviewPage() {
  const { overview, trips, tracking, audit, refresh, data, tripItems } =
    useOverviewPageController();
  if (overview.isLoading) {
    return (
      <>
        <PageHeader
          title="Fleet overview"
          description="Live operational metrics from the backend."
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonStat />
          <SkeletonStat />
          <SkeletonStat />
          <SkeletonStat />
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <SkeletonCard className="min-h-64" />
          <SkeletonCard className="min-h-64" />
        </div>
      </>
    );
  }
  if (overview.isError) {
    return (
      <>
        <PageHeader
          title="Fleet overview"
          description="Live operational metrics from the backend."
        />
        <Card>
          <ErrorState
            message={overview.error.message}
            onRetry={() => overview.refetch()}
          />
        </Card>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Fleet overview"
        description="Every metric below is computed from live backend data — no hardcoded counts."
        actions={
          <Button variant="secondary" size="sm" onClick={refresh}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={Bus}
          label="Registered buses"
          value={data.total_buses}
          hint={`${data.active_buses} active`}
        />
        <StatCard
          icon={Activity}
          label="Active trips"
          value={data.active_trips}
          hint={
            data.stale_trips > 0
              ? `${data.stale_trips} with stale position`
              : "All positions fresh"
          }
          tone={data.stale_trips > 0 ? "warning" : "brand"}
        />
        <StatCard
          icon={UserRound}
          label="Registered drivers"
          value={data.total_drivers}
          hint={`${data.active_drivers} active`}
        />
        <StatCard
          icon={TriangleAlert}
          label="Open incidents"
          value={data.open_incidents}
          hint={data.open_incidents > 0 ? "Needs attention" : "Nothing open"}
          tone={data.open_incidents > 0 ? "warning" : "neutral"}
        />
      </div>

      {data.stale_trips > 0 && (
        <Banner tone="warning" title="Stale positions detected">
          {data.stale_trips} active{" "}
          {data.stale_trips === 1 ? "trip has" : "trips have"} not reported a
          fresh position within the freshness threshold. Their last observed
          timestamps are shown in the table.
        </Banner>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Live fleet map"
            description="Live bus positions on OpenStreetMap (Leaflet). Google Maps is used when a key is configured."
          />
          <CardBody className="p-4">
            <FleetMapPanel buses={tracking.data || []} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Active trips"
            description={
              tripItems.length
                ? `${tripItems.length} running now`
                : "No trips are running"
            }
            actions={
              <a
                href="/admin/trips"
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                View all
              </a>
            }
          />
          <Table
            columns={[
              {
                key: "bus",
                label: "Bus",
              },
              {
                key: "route",
                label: "Route",
              },
              {
                key: "driver",
                label: "Driver",
              },
              {
                key: "started",
                label: "Started",
              },
            ]}
          >
            <TableState
              loading={trips.isLoading}
              error={trips.isError ? trips.error.message : null}
              isEmpty={!trips.isLoading && tripItems.length === 0}
              emptyTitle="No active trips"
              emptyDescription="Trips appear here as soon as a driver starts an assigned trip."
              onRetry={() => trips.refetch()}
              colSpan={4}
            >
              {tripItems.map((trip) => (
                <Tr key={trip.id}>
                  <Td className="font-medium">{trip.bus_number}</Td>
                  <Td>
                    <span className="block">{trip.route_number}</span>
                    <span className="block text-xs text-ink-muted">
                      {trip.route_name}
                    </span>
                  </Td>
                  <Td className="text-ink-muted">{trip.driver_name}</Td>
                  <Td className="text-xs text-ink-muted">
                    {formatTime(trip.started_at)}
                  </Td>
                </Tr>
              ))}
            </TableState>
          </Table>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Latest operational events"
          description="Audited privileged actions from the audit trail."
          actions={
            <a
              href="/admin/settings"
              className="text-xs font-semibold text-brand-700 hover:underline"
            >
              Full audit log
            </a>
          }
        />
        <Table
          columns={[
            {
              key: "when",
              label: "When",
            },
            {
              key: "actor",
              label: "Actor",
            },
            {
              key: "action",
              label: "Action",
            },
            {
              key: "entity",
              label: "Target",
            },
            {
              key: "outcome",
              label: "Outcome",
            },
          ]}
        >
          <TableState
            loading={audit.isLoading}
            error={audit.isError ? audit.error.message : null}
            isEmpty={!audit.isLoading && (audit.data?.items || []).length === 0}
            emptyTitle="No events yet"
            emptyDescription="Administrative actions will be recorded here."
            onRetry={() => audit.refetch()}
            colSpan={5}
          >
            {(audit.data?.items || []).map((event) => (
              <Tr key={event.id}>
                <Td className="text-xs text-ink-muted">
                  {formatTime(event.created_at)}
                </Td>
                <Td className="text-xs">{event.actor_email || "system"}</Td>
                <Td className="font-mono text-xs">{event.action}</Td>
                <Td className="text-xs text-ink-muted">{event.entity_type}</Td>
                <Td>
                  <Badge
                    tone={
                      event.outcome === "success"
                        ? "success"
                        : event.outcome === "denied"
                          ? "warning"
                          : "danger"
                    }
                  >
                    {event.outcome}
                  </Badge>
                </Td>
              </Tr>
            ))}
          </TableState>
        </Table>
      </Card>
    </>
  );
}
