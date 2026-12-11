import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/Toast";

const loginStaff = vi.fn();
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: null, loading: false, loginStaff, logout: vi.fn() }) }));

const post = vi.fn();
const get = vi.fn(async (url: string) => {
  if (url === "/public/scheduling") return { data: { default_date: "2026-12-11", default_time: "15:30", min_date: "2026-12-11", max_date: "2027-01-10", lead_time_minutes: 240, booking_horizon_days: 30 } };
  return { data: [] };
});
vi.mock("../services/api", async (orig) => ({
  ...(await orig<any>()),
  get: (...a: any[]) => (get as any)(...a),
  post: (...a: any[]) => post(...a),
  http: { post: (...a: any[]) => post(...a), get: vi.fn() },
}));
vi.mock("../context/ConfigContext", () => ({
  useConfig: () => ({
    ready: true, error: null, reload() {},
    settings: { business_name: "Laadli Enterprises", lead_time_minutes: 240, booking_horizon_days: 30, max_quantity_per_item: 100, contact_number: "", whatsapp_number: "" },
    products: [
      { id: "p1", name: "Normal Water", price: 30, unit: "can", available: true, display_order: 1, description: "" },
      { id: "p2", name: "Mineral Water", price: 40, unit: "can", available: true, display_order: 2, description: "" },
    ],
  }),
}));

import PlaceOrder from "../pages/public/PlaceOrder";
import { StaffLogin } from "../pages/public/Auth";

beforeEach(() => { vi.clearAllMocks(); });

describe("staff login", () => {
  it("shows validation errors and does not call the API when empty", async () => {
    render(<MemoryRouter><StaffLogin /></MemoryRouter>);
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByText(/enter your mobile, username, email or employee code/i)).toBeInTheDocument();
    expect(loginStaff).not.toHaveBeenCalled();
  });

  it("signs in and routes an admin to the dashboard", async () => {
    loginStaff.mockResolvedValue({ role: "admin", name: "Admin" });
    render(
      <MemoryRouter initialEntries={["/staff"]}>
        <Routes><Route path="/staff" element={<StaffLogin />} /><Route path="/admin" element={<p>ADMIN HOME</p>} /></Routes>
      </MemoryRouter>,
    );
    await userEvent.type(screen.getByLabelText(/mobile, username, email or employee code/i), "9000000001");
    await userEvent.type(screen.getByLabelText(/^password/i), "secret-pass");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    await waitFor(() => expect(loginStaff).toHaveBeenCalledWith("9000000001", "secret-pass"));
    expect(await screen.findByText("ADMIN HOME")).toBeInTheDocument();
  });

  it("shows the server error for bad credentials", async () => {
    loginStaff.mockRejectedValue({ isAxiosError: true, response: { data: { error: { message: "Invalid credentials" } } } });
    render(<MemoryRouter><StaffLogin /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText(/mobile, username, email or employee code/i), "EMP001");
    await userEvent.type(screen.getByLabelText(/^password/i), "wrong");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByText(/invalid credentials/i)).toBeInTheDocument();
  });
});

describe("guest order form", () => {
  it("preselects the server-computed default slot and validates before ordering", async () => {
    render(<MemoryRouter><ToastProvider><PlaceOrder /></ToastProvider></MemoryRouter>);
    await waitFor(() => expect((screen.getByLabelText(/^time/i) as HTMLInputElement).value).toBe("15:30"));
    expect((screen.getByLabelText(/^date/i) as HTMLInputElement).value).toBe("2026-12-11");

    await userEvent.click(screen.getByRole("button", { name: /review order/i }));
    expect(await screen.findByText(/select at least one can/i)).toBeInTheDocument();
    expect(screen.getByText(/full name is required/i)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("updates the estimated total as quantities change", async () => {
    render(<MemoryRouter><ToastProvider><PlaceOrder /></ToastProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole("button", { name: /increase normal water/i }));
    await userEvent.click(screen.getByRole("button", { name: /increase normal water/i }));
    await userEvent.click(screen.getByRole("button", { name: /increase mineral water/i }));
    expect(screen.getAllByText(/₹100\.00/).length).toBeGreaterThan(0); // 2x30 + 1x40
  });
});
