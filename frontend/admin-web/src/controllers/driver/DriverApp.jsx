import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { get, post } from "../../models/api";
import { useAuth } from "../auth";
export function useDriverAppController() {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [gpsState, setGpsState] = useState("idle");
  const [sharingState, setSharingState] = useState("idle"); // idle | sending | confirmed | offline | error
  const [network, setNetwork] = useState(
    navigator.onLine ? "online" : "offline",
  );
  const [lastSent, setLastSent] = useState(null);
  const [lastSentAt, setLastSentAt] = useState(null);
  const [sendError, setSendError] = useState(null);
  const [samples, setSamples] = useState(0);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const watchIdRef = useRef(null);
  const tripRef = useRef(null);
  const seqRef = useRef(0);
  const pendingSampleRef = useRef(null);
  const retryCountRef = useRef(0);
  const MAX_RECONNECT_RETRIES = 3;
  const handleLogout = () => {
    stopWatching();
    logout();
    navigate("/login/driver");
  };
  const assignment = useQuery({
    queryKey: ["driver/assignment"],
    queryFn: () => get("/driver/assignment"),
    refetchInterval: 30000,
  });
  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({
      queryKey: ["driver/assignment"],
    });
  }, [queryClient]);
  const startMutation = useMutation({
    mutationFn: () => post("/driver/trips/start", {}),
    onSuccess: () => {
      seqRef.current = 0;
      retryCountRef.current = 0;
      pendingSampleRef.current = null;
      setSamples(0);
      setSharingState("idle");
      invalidate();
      setSendError(null);
    },
    onError: (err) => setSendError(err.message),
  });
  const endMutation = useMutation({
    mutationFn: (tripId) => post(`/driver/trips/${tripId}/end`, {}),
    onSuccess: () => {
      pendingSampleRef.current = null;
      invalidate();
      setConfirmEnd(false);
      stopWatching();
    },
    onError: (err) => {
      setConfirmEnd(false);
      setSendError(err.message);
    },
  });

  // active_trip comes nested in the assignment response
  const activeTrip = assignment.data?.active_trip || null;
  tripRef.current = activeTrip;

  const stopWatching = useCallback(() => {
    if (watchIdRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    pendingSampleRef.current = null;
    setGpsState("idle");
    setSharingState("idle");
  }, []);

  const sendSample = useCallback(
    (coords) => {
      const t = tripRef.current;
      if (!t) return;
      seqRef.current += 1;
      const payload = {
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy_m: coords.accuracy != null ? Math.round(coords.accuracy) : null,
        observed_at: new Date().toISOString(),
        sequence: seqRef.current,
      };
      if (!navigator.onLine) {
        // Keep only the latest observation while offline (bounded queue of size 1).
        pendingSampleRef.current = coords;
        setSharingState("offline");
        return;
      }
      setSharingState((prev) => (prev === "confirmed" ? "confirmed" : "sending"));
      post(`/driver/trips/${t.id}/location`, payload)
        .then((res) => {
          if (res.accepted) {
            retryCountRef.current = 0;
            pendingSampleRef.current = null;
            setSamples((n) => n + 1);
            setLastSent(payload);
            setLastSentAt(res.received_at || new Date().toISOString());
            setSendError(null);
            setSharingState("confirmed");
          } else {
            setSendError(res.reason || "Sample rejected");
            setSharingState("error");
          }
        })
        .catch((err) => {
          setSendError(err.message);
          if (err.status === 409 || err.status === 401 || err.status === 403) {
            // Trip ended or authorization revoked while sharing — stop capture and reconcile.
            stopWatching();
            invalidate();
            return;
          }
          if (err.status === 0 && retryCountRef.current < MAX_RECONNECT_RETRIES) {
            pendingSampleRef.current = coords;
            setSharingState("offline");
          } else {
            setSharingState("error");
          }
        });
    },
    [invalidate, stopWatching],
  );

  useEffect(() => {
    const on = async () => {
      setNetwork("online");
      if (!tripRef.current) return;
      // Revalidate session and active trip status before resuming sharing (SRS D-06).
      try {
        const refreshed = await get("/driver/assignment");
        queryClient.setQueryData(["driver/assignment"], refreshed);
        if (!refreshed?.active_trip) {
          stopWatching();
          return;
        }
        tripRef.current = refreshed.active_trip;
        if (
          pendingSampleRef.current &&
          retryCountRef.current < MAX_RECONNECT_RETRIES
        ) {
          retryCountRef.current += 1;
          const latest = pendingSampleRef.current;
          pendingSampleRef.current = null;
          sendSample(latest);
        }
      } catch (err) {
        setSendError(err.message);
        setSharingState("error");
      }
    };
    const off = () => {
      setNetwork("offline");
      if (tripRef.current) setSharingState("offline");
    };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [queryClient, sendSample, stopWatching]);

  const startWatching = useCallback(() => {
    if (!navigator.geolocation || !tripRef.current) {
      setGpsState("unavailable");
      setSharingState("error");
      return;
    }
    setGpsState("locating");
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsState("active");
        sendSample({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      },
      (err) => {
        setGpsState(
          err.code === err.PERMISSION_DENIED ? "denied" : "unavailable",
        );
        setSharingState("error");
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      },
    );
  }, [sendSample]);
  useEffect(
    () => () => {
      if (watchIdRef.current != null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    },
    [],
  );
  useEffect(() => {
    if (activeTrip && watchIdRef.current == null) {
      startWatching();
    } else if (!activeTrip && watchIdRef.current != null) {
      stopWatching();
    }
  }, [activeTrip, startWatching, stopWatching]);
  const a = assignment.data?.assignment;
  return {
    profile,
    gpsState,
    sharingState,
    network,
    lastSent,
    lastSentAt,
    sendError,
    setSendError,
    samples,
    confirmEnd,
    setConfirmEnd,
    handleLogout,
    assignment,
    invalidate,
    startMutation,
    endMutation,
    activeTrip,
    startWatching,
    a,
  };
}

export function useDriverNetworkController() {
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [stops, setStops] = useState([]);
  const [activeBuses, setActiveBuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadNetwork = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [busRes, routeRes, stopRes, trackingRes] = await Promise.allSettled(
        [
          get("/catalog/buses?page_size=50"),
          get("/catalog/routes?page_size=50"),
          get("/catalog/stops?page_size=50"),
          get("/tracking/active"),
        ],
      );
      if (busRes.status === "fulfilled") setBuses(busRes.value?.items || []);
      if (routeRes.status === "fulfilled")
        setRoutes(routeRes.value?.items || []);
      if (stopRes.status === "fulfilled") setStops(stopRes.value?.items || []);
      if (trackingRes.status === "fulfilled") {
        setActiveBuses(
          Array.isArray(trackingRes.value) ? trackingRes.value : [],
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNetwork();
  }, [loadNetwork]);

  return {
    buses,
    routes,
    stops,
    activeBuses,
    loading,
    error,
    loadNetwork,
  };
}

export function useDriverAlertsController() {
  const [alerts, setAlerts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [markingId, setMarkingId] = useState(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [alertsRes, notifRes] = await Promise.all([
        get("/me/alerts"),
        get("/me/notifications?page_size=50"),
      ]);
      setAlerts(Array.isArray(alertsRes) ? alertsRes : []);
      setNotifications(notifRes?.items || []);
    } catch (err) {
      setError(err.message || "Could not load alerts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const markRead = useCallback(async (id) => {
    setMarkingId(id);
    try {
      const updated = await post(`/me/notifications/${id}/read`, {});
      setNotifications((prev) =>
        prev.map((item) => (item.id === id ? updated : item)),
      );
    } catch (err) {
      setError(err.message || "Could not mark notification as read.");
    } finally {
      setMarkingId(null);
    }
  }, []);

  return {
    alerts,
    notifications,
    loading,
    error,
    markingId,
    loadAlerts,
    markRead,
  };
}
