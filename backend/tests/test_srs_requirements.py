"""Comprehensive SRS positive and negative verification tests against disposable SQLite."""

import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    database = tmp_path_factory.mktemp("srs") / "test_srs.db"
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{database}")
        patch.setenv("ENVIRONMENT", "development")
        patch.setenv("AUTH_MODE", "development")
        from app import bootstrap_admin as boot_mod
        from app.models import database as db_mod
        from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

        test_engine = create_async_engine(f"sqlite+aiosqlite:///{database}", future=True)
        test_session = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)
        patch.setattr(db_mod, "engine", test_engine)
        patch.setattr(db_mod, "SessionLocal", test_session)
        patch.setattr(boot_mod, "SessionLocal", test_session)

        from app.main import app

        with TestClient(app) as test_client:
            asyncio.run(boot_mod.bootstrap("admin@example.com", "Synthetic-admin-pass-123"))
            yield test_client


def login(client: TestClient, email: str, password: str) -> dict[str, str]:
    resp = client.post("/api/v1/auth/dev/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_readiness_endpoint(client: TestClient):
    resp = client.get("/api/ready")
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "ready"
    assert resp.json()["database"] == "ok"


def test_auth_registration_escalation_and_profile_allowlist(client: TestClient):
    # AUTH-01: forged role in signup is rejected (extra=forbid)
    forged = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Attempt Escalation",
            "email": "forged@example.com",
            "password": "Synthetic-pass-123",
            "accept_terms": True,
            "role": "admin",
        },
    )
    assert forged.status_code == 422

    # AUTH-01: valid passenger registration succeeds; duplicate returns 409
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Passenger One",
            "email": "p1@example.com",
            "password": "Synthetic-pass-123",
            "accept_terms": True,
        },
    )
    assert reg.status_code == 201, reg.text
    p1_id = reg.json()["id"]
    assert reg.json()["role"] == "passenger"

    dup = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Passenger Dup",
            "email": "p1@example.com",
            "password": "Synthetic-pass-123",
            "accept_terms": True,
        },
    )
    assert dup.status_code == 409

    # P-06 & AUTH-03: self-profile allows full_name/phone, forbids role/is_active
    p1_headers = login(client, "p1@example.com", "Synthetic-pass-123")
    ok_patch = client.patch(
        "/api/v1/auth/me",
        headers=p1_headers,
        json={"full_name": "Passenger Updated", "phone": "+92-300-0000001"},
    )
    assert ok_patch.status_code == 200, ok_patch.text
    assert ok_patch.json()["full_name"] == "Passenger Updated"
    assert ok_patch.json()["phone"] == "+92-300-0000001"

    bad_patch = client.patch(
        "/api/v1/auth/me",
        headers=p1_headers,
        json={"role": "admin"},
    )
    assert bad_patch.status_code == 422

    # AUTH-03: deactivated passenger cannot access protected endpoints
    admin_headers = login(client, "admin@example.com", "Synthetic-admin-pass-123")
    deact = client.patch(
        f"/api/v1/admin/passengers/{p1_id}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert deact.status_code == 200, deact.text
    assert client.get("/api/v1/auth/me", headers=p1_headers).status_code == 403

    # Reactivate for subsequent tests
    react = client.patch(
        f"/api/v1/admin/passengers/{p1_id}",
        headers=admin_headers,
        json={"is_active": True},
    )
    assert react.status_code == 200


def test_catalog_invariants_loop_stops_and_duplicate_conflicts(client: TestClient):
    admin_headers = login(client, "admin@example.com", "Synthetic-admin-pass-123")

    # A-02: duplicate registration_number on update returns 409
    b1 = client.post(
        "/api/v1/admin/buses",
        headers=admin_headers,
        json={"bus_number": "SRS-BUS-1", "registration_number": "LEB-1001", "operator": "Speedo"},
    )
    assert b1.status_code == 201, b1.text
    b2 = client.post(
        "/api/v1/admin/buses",
        headers=admin_headers,
        json={"bus_number": "SRS-BUS-2", "registration_number": "LEB-1002", "operator": "Electric"},
    )
    assert b2.status_code == 201, b2.text
    dup_reg = client.patch(
        f"/api/v1/admin/buses/{b2.json()['id']}",
        headers=admin_headers,
        json={"registration_number": "LEB-1001"},
    )
    assert dup_reg.status_code == 409

    # A-03: stops + route with loop (non-consecutive repeated stop allowed; consecutive rejected)
    s1 = client.post(
        "/api/v1/admin/stops",
        headers=admin_headers,
        json={"name": "Stop Alpha", "latitude": 31.5200, "longitude": 74.3500},
    ).json()
    s2 = client.post(
        "/api/v1/admin/stops",
        headers=admin_headers,
        json={"name": "Stop Beta", "latitude": 31.5300, "longitude": 74.3600},
    ).json()

    r1 = client.post(
        "/api/v1/admin/routes",
        headers=admin_headers,
        json={
            "route_number": "R-LOOP",
            "name": "Loop Corridor",
            "origin": "Stop Alpha",
            "destination": "Stop Alpha",
            "direction": "outbound",
            "path": [[74.3500, 31.5200], [74.3550, 31.5250], [74.3600, 31.5300]],
        },
    )
    assert r1.status_code == 201, r1.text
    route_id = r1.json()["id"]

    # Non-consecutive repeat (A -> B -> A) allowed per SRS decision register
    loop_ok = client.put(
        f"/api/v1/admin/routes/{route_id}/stops",
        headers=admin_headers,
        json={"stop_ids": [s1["id"], s2["id"], s1["id"]]},
    )
    assert loop_ok.status_code == 200, loop_ok.text
    assert [s["sequence"] for s in loop_ok.json()["stops"]] == [1, 2, 3]

    # Consecutive duplicate (A -> A) rejected
    consec_bad = client.put(
        f"/api/v1/admin/routes/{route_id}/stops",
        headers=admin_headers,
        json={"stop_ids": [s1["id"], s1["id"]]},
    )
    assert consec_bad.status_code == 422


def test_driver_trip_gps_validation_privacy_approaching_and_eta(client: TestClient):
    admin_headers = login(client, "admin@example.com", "Synthetic-admin-pass-123")
    p1_headers = login(client, "p1@example.com", "Synthetic-pass-123")

    # Provision two drivers
    d1_resp = client.post(
        "/api/v1/admin/drivers",
        headers=admin_headers,
        json={
            "full_name": "Driver One",
            "email": "d1@example.com",
            "driver_code": "DRV-001",
            "temporary_password": "Synthetic-driver-123",
        },
    )
    assert d1_resp.status_code == 201, d1_resp.text
    d1 = d1_resp.json()

    d2_resp = client.post(
        "/api/v1/admin/drivers",
        headers=admin_headers,
        json={
            "full_name": "Driver Two",
            "email": "d2@example.com",
            "driver_code": "DRV-002",
            "temporary_password": "Synthetic-driver-123",
        },
    )
    assert d2_resp.status_code == 201, d2_resp.text

    d1_headers = login(client, "d1@example.com", "Synthetic-driver-123")
    d2_headers = login(client, "d2@example.com", "Synthetic-driver-123")

    # D-01: explicit no assignment before admin assigns
    no_asg = client.get("/api/v1/driver/assignment", headers=d1_headers)
    assert no_asg.status_code == 200
    assert no_asg.json()["assignment"] is None

    # D-02: starting without assignment fails with 409
    assert client.post("/api/v1/driver/trips/start", headers=d1_headers).status_code == 409

    # Create bus, stops, route with path, and assignment
    bus = client.post(
        "/api/v1/admin/buses",
        headers=admin_headers,
        json={"bus_number": "SRS-LIVE-1", "operator": "Speedo"},
    ).json()
    stop_start = client.post(
        "/api/v1/admin/stops",
        headers=admin_headers,
        json={"name": "Start Terminal", "latitude": 31.5000, "longitude": 74.3000},
    ).json()
    stop_mid = client.post(
        "/api/v1/admin/stops",
        headers=admin_headers,
        json={"name": "Mid Station", "latitude": 31.5100, "longitude": 74.3100},
    ).json()
    stop_end = client.post(
        "/api/v1/admin/stops",
        headers=admin_headers,
        json={"name": "End Terminal", "latitude": 31.5200, "longitude": 74.3200},
    ).json()
    route = client.post(
        "/api/v1/admin/routes",
        headers=admin_headers,
        json={
            "route_number": "R-LIVE",
            "name": "Canal Line",
            "origin": "Start Terminal",
            "destination": "End Terminal",
            "direction": "outbound",
            "path": [[74.3000, 31.5000], [74.3100, 31.5100], [74.3200, 31.5200]],
        },
    ).json()
    assert (
        client.put(
            f"/api/v1/admin/routes/{route['id']}/stops",
            headers=admin_headers,
            json={"stop_ids": [stop_start["id"], stop_mid["id"], stop_end["id"]]},
        ).status_code
        == 200
    )

    asg = client.post(
        "/api/v1/admin/assignments",
        headers=admin_headers,
        json={"driver_id": d1["id"], "bus_id": bus["id"], "route_id": route["id"]},
    )
    assert asg.status_code == 201, asg.text

    # D-02: start trip; duplicate start returns 409
    trip_resp = client.post("/api/v1/driver/trips/start", headers=d1_headers)
    assert trip_resp.status_code == 201, trip_resp.text
    trip_id = trip_resp.json()["id"]
    assert client.post("/api/v1/driver/trips/start", headers=d1_headers).status_code == 409

    # A-01 / A-02 / A-03: cannot deactivate driver, bus, route, or stop during active trip
    assert (
        client.patch(
            f"/api/v1/admin/drivers/{d1['id']}", headers=admin_headers, json={"is_active": False}
        ).status_code
        == 409
    )
    assert (
        client.patch(
            f"/api/v1/admin/buses/{bus['id']}", headers=admin_headers, json={"is_active": False}
        ).status_code
        == 409
    )
    assert (
        client.patch(
            f"/api/v1/admin/routes/{route['id']}", headers=admin_headers, json={"is_active": False}
        ).status_code
        == 409
    )
    assert (
        client.patch(
            f"/api/v1/admin/stops/{stop_mid['id']}", headers=admin_headers, json={"is_active": False}
        ).status_code
        == 409
    )

    # P-04: before any GPS observation, stop approaching reports status=unknown (never approaching)
    before_gps = client.get(
        f"/api/v1/tracking/stops/{stop_end['id']}/approaching", headers=p1_headers
    )
    assert before_gps.status_code == 200, before_gps.text
    assert before_gps.json()["buses"][0]["approach_status"] == "unknown"
    assert before_gps.json()["buses"][0]["approach_reason"] == "no_observation"

    now = datetime.now(timezone.utc)
    # D-04: cross-driver GPS rejected with 403
    assert (
        client.post(
            f"/api/v1/driver/trips/{trip_id}/location",
            headers=d2_headers,
            json={
                "latitude": 31.5000,
                "longitude": 74.3000,
                "accuracy_m": 15,
                "observed_at": now.isoformat(),
                "sequence": 1,
            },
        ).status_code
        == 403
    )

    # D-04: poor accuracy (> location_min_accuracy_m), old sample, future sample rejected
    assert (
        client.post(
            f"/api/v1/driver/trips/{trip_id}/location",
            headers=d1_headers,
            json={
                "latitude": 31.5000,
                "longitude": 74.3000,
                "accuracy_m": 99999,
                "observed_at": now.isoformat(),
                "sequence": 1,
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/driver/trips/{trip_id}/location",
            headers=d1_headers,
            json={
                "latitude": 31.5000,
                "longitude": 74.3000,
                "accuracy_m": 15,
                "observed_at": (now - timedelta(minutes=15)).isoformat(),
                "sequence": 1,
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/driver/trips/{trip_id}/location",
            headers=d1_headers,
            json={
                "latitude": 31.5000,
                "longitude": 74.3000,
                "accuracy_m": 15,
                "observed_at": (now + timedelta(minutes=5)).isoformat(),
                "sequence": 1,
            },
        ).status_code
        == 422
    )

    # Valid GPS at Mid Station (sequence 2)
    ok_gps = client.post(
        f"/api/v1/driver/trips/{trip_id}/location",
        headers=d1_headers,
        json={
            "latitude": 31.5100,
            "longitude": 74.3100,
            "accuracy_m": 12,
            "observed_at": now.isoformat(),
            "sequence": 2,
        },
    )
    assert ok_gps.status_code == 200, ok_gps.text

    # Out-of-order sequence (1 < 2) rejected with 409
    assert (
        client.post(
            f"/api/v1/driver/trips/{trip_id}/location",
            headers=d1_headers,
            json={
                "latitude": 31.5000,
                "longitude": 74.3000,
                "accuracy_m": 12,
                "observed_at": now.isoformat(),
                "sequence": 1,
            },
        ).status_code
        == 409
    )

    # COM-01 / COM-02: passenger sees tracked bus WITHOUT private driver_name; admin sees driver_name
    p_active = client.get("/api/v1/tracking/active", headers=p1_headers).json()
    assert len(p_active) >= 1
    live_for_p = next(b for b in p_active if b["trip_id"] == trip_id)
    assert live_for_p["driver_name"] is None

    a_active = client.get("/api/v1/tracking/active", headers=admin_headers).json()
    live_for_a = next(b for b in a_active if b["trip_id"] == trip_id)
    assert live_for_a["driver_name"] == "Driver One"

    # P-01: nearby discovery finds fresh bus within radius
    nearby = client.get(
        "/api/v1/tracking/nearby?lat=31.5100&lon=74.3100&radius_m=500", headers=p1_headers
    )
    assert nearby.status_code == 200
    assert any(item["bus"]["trip_id"] == trip_id for item in nearby.json())

    # P-04: approaching End Terminal (approaching) vs Start Terminal (passed)
    appr_end = client.get(
        f"/api/v1/tracking/stops/{stop_end['id']}/approaching", headers=p1_headers
    ).json()
    assert appr_end["buses"][0]["approach_status"] == "approaching"
    assert appr_end["buses"][0]["remaining_distance_m"] > 0

    appr_start = client.get(
        f"/api/v1/tracking/stops/{stop_start['id']}/approaching", headers=p1_headers
    ).json()
    assert appr_start["buses"][0]["approach_status"] == "passed"
    assert appr_start["buses"][0]["approach_reason"] == "stop_already_passed"

    # P-05: ETA returns unavailable when eta_enabled=False (default), never invented
    eta_off = client.get(
        f"/api/v1/tracking/eta?trip_id={trip_id}&stop_id={stop_end['id']}", headers=p1_headers
    ).json()
    assert eta_off["available"] is False
    assert eta_off["reason"] == "eta_method_not_configured"

    # P-05: when eta_enabled=True, computes distance to target stop and flags passed stops
    from app.core.config import settings

    prev_eta = settings.eta_enabled
    settings.eta_enabled = True
    try:
        eta_end = client.get(
            f"/api/v1/tracking/eta?trip_id={trip_id}&stop_id={stop_end['id']}", headers=p1_headers
        ).json()
        assert eta_end["available"] is True
        assert eta_end["eta_seconds"] > 0

        eta_passed = client.get(
            f"/api/v1/tracking/eta?trip_id={trip_id}&stop_id={stop_start['id']}", headers=p1_headers
        ).json()
        assert eta_passed["available"] is False
        assert eta_passed["reason"] == "stop_already_passed"
    finally:
        settings.eta_enabled = prev_eta

    # D-03: cross-driver end denied (403); own end succeeds & is idempotent; GPS after end returns 409
    assert client.post(f"/api/v1/driver/trips/{trip_id}/end", headers=d2_headers).status_code == 403
    assert client.post(f"/api/v1/driver/trips/{trip_id}/end", headers=d1_headers).status_code == 200
    assert client.post(f"/api/v1/driver/trips/{trip_id}/end", headers=d1_headers).status_code == 200
    assert (
        client.post(
            f"/api/v1/driver/trips/{trip_id}/location",
            headers=d1_headers,
            json={
                "latitude": 31.5150,
                "longitude": 74.3150,
                "accuracy_m": 10,
                "observed_at": now.isoformat(),
                "sequence": 3,
            },
        ).status_code
        == 409
    )
    assert all(
        b["trip_id"] != trip_id
        for b in client.get("/api/v1/tracking/active", headers=p1_headers).json()
    )


def test_alerts_audience_expiry_and_ws_deactivation(client: TestClient):
    admin_headers = login(client, "admin@example.com", "Synthetic-admin-pass-123")
    p1_headers = login(client, "p1@example.com", "Synthetic-pass-123")
    d1_headers = login(client, "d1@example.com", "Synthetic-driver-123")

    now = datetime.now(timezone.utc)
    # P-07 & A-06: audience filtering and expires_at timezone handling
    assert (
        client.post(
            "/api/v1/admin/alerts",
            headers=admin_headers,
            json={
                "title": "Passenger Notice",
                "body": "Safe commuter notice",
                "severity": "info",
                "audience": "passengers",
                "expires_at": (now + timedelta(hours=2)).isoformat(),
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/v1/admin/alerts",
            headers=admin_headers,
            json={
                "title": "Admin Ops Alert",
                "body": "Internal operational detail",
                "severity": "critical",
                "audience": "admins",
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/v1/admin/alerts",
            headers=admin_headers,
            json={
                "title": "Expired Notice",
                "body": "Should not appear",
                "severity": "info",
                "audience": "all_authenticated",
                "expires_at": (now - timedelta(hours=1)).isoformat(),
            },
        ).status_code
        == 201
    )

    p_alerts = client.get("/api/v1/me/alerts", headers=p1_headers)
    assert p_alerts.status_code == 200, p_alerts.text
    p_titles = {a["title"] for a in p_alerts.json()}
    assert "Passenger Notice" in p_titles
    assert "Admin Ops Alert" not in p_titles
    assert "Expired Notice" not in p_titles

    d_alerts = client.get("/api/v1/me/alerts", headers=d1_headers)
    assert d_alerts.status_code == 200
    d_titles = {a["title"] for a in d_alerts.json()}
    assert "Passenger Notice" not in d_titles
    assert "Admin Ops Alert" not in d_titles

    # COM-02 / AUTH-03: WebSocket rejects disallowed browser Origin
    with pytest.raises(WebSocketDisconnect) as exc_origin:
        with client.websocket_connect(
            "/ws/tracking", headers={"origin": "https://evil.example.com"}
        ) as ws:
            ws.receive_text()
    assert exc_origin.value.code == 4403

    # COM-02 / AUTH-03: WebSocket closes when user is deactivated mid-session
    p1_me = client.get("/api/v1/auth/me", headers=p1_headers).json()
    with client.websocket_connect("/ws/tracking") as ws:
        ws.send_json({"type": "auth", "token": p1_headers["Authorization"].removeprefix("Bearer ")})
        ws.send_json({"type": "ping"})
        assert ws.receive_json()["type"] == "pong"

        # Deactivate passenger while socket is open
        assert (
            client.patch(
                f"/api/v1/admin/passengers/{p1_me['id']}",
                headers=admin_headers,
                json={"is_active": False},
            ).status_code
            == 200
        )
        ws.send_json({"type": "ping"})
        with pytest.raises(WebSocketDisconnect) as exc_deact:
            ws.receive_json()
        assert exc_deact.value.code == 4401
