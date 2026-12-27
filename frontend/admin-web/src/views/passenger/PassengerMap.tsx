import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map,
  useApiLoadingStatus,
  useMap,
} from "@vis.gl/react-google-maps";
import { LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  GOOGLE_MAPS_API_KEY,
} from "../../models/maps/googleMaps";
import type { Coordinates, NearbyBus } from "../../models/passenger";
import { PassengerLeafletMap } from "./PassengerLeafletMap";

export type PassengerMapProps = {
  position: Coordinates | null;
  focus:
    | (Coordinates & {
        label?: string;
      })
    | null;
  buses: NearbyBus[];
  onSelectBus: (bus: NearbyBus) => void;
};

const DEFAULT_CENTER = { lat: 31.5204, lng: 74.3587 };
const MAP_ID = "DEMO_MAP_ID";

function toGooglePosition(point: Coordinates) {
  return { lat: point.latitude, lng: point.longitude };
}

/**
 * Google Maps is preferred when a key is configured. The Leaflet/OpenStreetMap
 * map remains available for local development and keys that are unavailable.
 */
export function PassengerMap(props: PassengerMapProps) {
  const [fallback, setFallback] = useState(!GOOGLE_MAPS_API_KEY);

  if (fallback) return <PassengerLeafletMap {...props} />;

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={["places", "marker", "routes"]}
      onError={() => setFallback(true)}
    >
      <GooglePassengerMap
        {...props}
        onUnavailable={() => setFallback(true)}
      />
    </APIProvider>
  );
}

function GooglePassengerMap({
  position,
  focus,
  buses,
  onSelectBus,
  onUnavailable,
}: PassengerMapProps & { onUnavailable: () => void }) {
  const apiStatus = useApiLoadingStatus();
  const map = useMap();
  const centeredOnUserRef = useRef(false);
  const fittedBusesRef = useRef(false);
  const lastFocusKeyRef = useRef<string | null>(null);
  const busPositions = useMemo(
    () =>
      buses.flatMap((item) => {
        if (item.bus.latitude == null || item.bus.longitude == null) return [];
        return [
          {
            item,
            position: { lat: item.bus.latitude, lng: item.bus.longitude },
          },
        ];
      }),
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
    if (!map) return;

    if (focus) {
      const key = focus.latitude + "," + focus.longitude;
      if (lastFocusKeyRef.current !== key) {
        lastFocusKeyRef.current = key;
        centeredOnUserRef.current = false;
        map.setCenter(toGooglePosition(focus));
        map.setZoom(14);
      }
      return;
    }

    lastFocusKeyRef.current = null;
    if (position && !centeredOnUserRef.current) {
      centeredOnUserRef.current = true;
      map.setCenter(toGooglePosition(position));
      map.setZoom(15);
      return;
    }

    if (!position && busPositions.length > 0 && !fittedBusesRef.current) {
      fittedBusesRef.current = true;
      if (busPositions.length === 1) {
        map.setCenter(busPositions[0].position);
        map.setZoom(15);
        return;
      }

      const bounds = new google.maps.LatLngBounds();
      busPositions.forEach(({ position: point }) => bounds.extend(point));
      map.fitBounds(bounds, 64);
    }
  }, [busPositions, focus, map, position]);

  return (
    <div className="ps-google-map-shell">
      <div className="ps-map-canvas" role="region" aria-label="Bus map">
        <Map
          defaultCenter={DEFAULT_CENTER}
          defaultZoom={13}
          mapId={MAP_ID}
          gestureHandling="greedy"
          clickableIcons={false}
          fullscreenControl={false}
          mapTypeControl={false}
          streetViewControl={false}
          className="ps-map-canvas"
        >
          {position && (
            <AdvancedMarker
              position={toGooglePosition(position)}
              title="Your location"
              zIndex={30}
            >
              <span className="ps-google-marker ps-google-marker-user" />
            </AdvancedMarker>
          )}
          {focus && (
            <AdvancedMarker
              position={toGooglePosition(focus)}
              title={focus.label || "Searched place"}
              zIndex={40}
            >
              <span className="ps-google-marker ps-google-marker-focus" />
            </AdvancedMarker>
          )}
          {busPositions.map(({ item, position: point }) => (
            <AdvancedMarker
              key={item.bus.trip_id}
              position={point}
              title={item.bus.route_number + " · " + item.bus.bus_number}
              onClick={() => onSelectBus(item)}
              zIndex={10}
            >
              <span className="ps-google-bus-marker">
                {item.bus.route_number}
              </span>
            </AdvancedMarker>
          ))}
        </Map>
      </div>
      {!map && (
        <div className="ps-map-placeholder" aria-live="polite">
          <span className="ps-map-symbol" aria-hidden="true">
            <LoaderCircle className="ps-spin" size={28} />
          </span>
          <h1>Loading the map…</h1>
          <p>
            Your location and nearby buses will appear as soon as the map is
            ready.
          </p>
        </div>
      )}
    </div>
  );
}
