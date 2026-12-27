import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { get, post } from "../src/models/api";
import { DriverApp } from "../src/views/driver/DriverApp";
import { PassengerAccount } from "../src/views/passenger/PassengerAccount";

vi.mock("../src/models/api", () => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  getToken: () => "synthetic-token",
}));

vi.mock("../src/controllers/auth", () => ({
  useAuth: () => ({
    profile: {
      id: "driver-prof-1",
      full_name: "Synthetic Driver",
      email: "driver@example.com",
      role: "driver",
    },
    logout: vi.fn(),
  }),
}));

function makeWrapper(initialEntries = ["/driver"]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }) => (
    <MemoryRouter initialEntries={initialEntries}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

describe("SRS frontend flows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () {
        this.setAttribute("open", "");
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function () {
        this.removeAttribute("open");
      };
    }
  });

  it("renders DriverApp Network tab with active buses from array /tracking/active", async () => {
    get.mockImplementation((path) => {
      if (path === "/driver/assignment") {
        return Promise.resolve({ assignment: null, active_trip: null });
      }
      if (path === "/tracking/active") {
        return Promise.resolve([
          {
            trip_id: "t-1",
            bus_number: "SPD-01",
            route_number: "R1",
            route_name: "Canal",
            freshness: "fresh",
          },
          {
            trip_id: "t-2",
            bus_number: "GRN-09",
            route_number: "R4",
            route_name: "Mall Road",
            freshness: "stale",
          },
        ]);
      }
      if (path.startsWith("/catalog/buses")) {
        return Promise.resolve({
          items: [{ id: "b-1", bus_number: "SPD-01", has_active_trip: true }],
          total: 1,
        });
      }
      if (path.startsWith("/catalog/routes")) {
        return Promise.resolve({
          items: [
            {
              id: "r-1",
              route_number: "R1",
              name: "Canal",
              origin: "Thokar",
              destination: "Jallo",
            },
          ],
          total: 1,
        });
      }
      if (path.startsWith("/catalog/stops")) {
        return Promise.resolve({
          items: [{ id: "s-1", name: "Liberty Chowk" }],
          total: 1,
        });
      }
      return Promise.resolve({ items: [], total: 0 });
    });

    const Wrapper = makeWrapper(["/driver/network"]);
    render(
      <Routes>
        <Route path="/driver/*" element={<DriverApp />} />
      </Routes>,
      { wrapper: Wrapper },
    );

    await waitFor(() =>
      expect(
        screen.getByText(/buses currently sharing location \(2\)/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getAllByText("SPD-01")).toHaveLength(2);
    expect(screen.getAllByText("R1 · Canal")).toHaveLength(2);
    expect(screen.getByText("fresh")).toBeInTheDocument();
    expect(screen.getByText("GRN-09")).toBeInTheDocument();
    expect(screen.getByText("R4 · Mall Road")).toBeInTheDocument();
    expect(screen.getByText("stale")).toBeInTheDocument();
    expect(screen.getByText("Liberty Chowk")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/tracking/active");
  });

  it("renders DriverApp Alerts tab and marks notifications read via controller", async () => {
    get.mockImplementation((path) => {
      if (path === "/driver/assignment") {
        return Promise.resolve({ assignment: null, active_trip: null });
      }
      if (path === "/me/alerts") {
        return Promise.resolve([
          {
            id: "al-1",
            title: "Route diversion",
            body: "Use alternate lane near Liberty.",
            severity: "warning",
            created_at: new Date().toISOString(),
          },
        ]);
      }
      if (path.startsWith("/me/notifications")) {
        return Promise.resolve({
          items: [
            {
              id: "n-1",
              title: "Shift update",
              body: "Check assignment before departure.",
              category: "system",
              read_at: null,
              created_at: new Date().toISOString(),
            },
          ],
          total: 1,
          page: 1,
          page_size: 50,
        });
      }
      return Promise.resolve({ items: [], total: 0 });
    });
    post.mockResolvedValue({
      id: "n-1",
      title: "Shift update",
      body: "Check assignment before departure.",
      category: "system",
      read_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });

    const Wrapper = makeWrapper(["/driver/alerts"]);
    render(
      <Routes>
        <Route path="/driver/*" element={<DriverApp />} />
      </Routes>,
      { wrapper: Wrapper },
    );

    await waitFor(() =>
      expect(screen.getByText("Route diversion")).toBeInTheDocument(),
    );
    expect(screen.getByText("Shift update")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /mark read/i }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/me/notifications/n-1/read", {}),
    );
    await waitFor(() =>
      expect(screen.getByText("Read")).toBeInTheDocument(),
    );
  });

  it("renders PassengerAccount alerts/notifications panel and honest About ETA copy (P-07)", async () => {
    get.mockImplementation((path) => {
      if (path === "/me/alerts") {
        return Promise.resolve([
          {
            id: "al-p1",
            title: "Service advisory",
            body: "Green Electric buses running on schedule.",
            severity: "info",
            audience: "passengers",
            is_published: true,
            expires_at: null,
            created_at: new Date().toISOString(),
          },
        ]);
      }
      if (path.startsWith("/me/notifications")) {
        return Promise.resolve({
          items: [
            {
              id: "np-1",
              title: "Welcome commuter",
              body: "Notifications are enabled.",
              category: "system",
              read_at: null,
              created_at: new Date().toISOString(),
            },
          ],
          total: 1,
          page: 1,
          page_size: 50,
        });
      }
      return Promise.resolve({ items: [], total: 0 });
    });
    post.mockResolvedValue({
      id: "np-1",
      title: "Welcome commuter",
      body: "Notifications are enabled.",
      category: "system",
      read_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });

    const Wrapper = makeWrapper(["/passenger/account"]);
    render(
      <PassengerAccount
        auth={{
          profile: {
            id: "p-1",
            full_name: "Commuter One",
            email: "commuter@example.com",
            role: "passenger",
          },
          reload: vi.fn(),
          logout: vi.fn(),
        }}
        location={{
          permission: "prompt",
          position: null,
          locating: false,
          error: null,
          locate: vi.fn(),
        }}
      />,
      { wrapper: Wrapper },
    );

    await waitFor(() =>
      expect(screen.getByText(/1 unread/i)).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /alerts & notifications/i }),
    );
    await waitFor(() =>
      expect(screen.getByText("Service advisory")).toBeInTheDocument(),
    );
    expect(screen.getByText("Welcome commuter")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /mark read/i }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/me/notifications/np-1/read", {}),
    );

    // Close Alerts modal and open About TrackSafar panel
    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    fireEvent.click(screen.getByRole("button", { name: /about tracksafar/i }));

    await waitFor(() =>
      expect(
        screen.getByText(/conditional arrival estimates are shown/i),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByText(/route geometry, fresh bus positions, and eta configuration/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/arrival estimates are not available in this version/i),
    ).not.toBeInTheDocument();
  });
});
