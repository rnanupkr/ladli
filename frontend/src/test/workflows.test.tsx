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
let mockAreas: { id: string; name: string }[] = [];
vi.mock("../context/ConfigContext", async (orig) => ({
  ...(await orig<any>()),
  useConfig: () => ({
    ready: true, error: null, reload() {}, areas: mockAreas,
    settings: { business_name: "Laadli Enterprises", lead_time_minutes: 240, booking_horizon_days: 30, max_quantity_per_item: 100, contact_number: "", whatsapp_number: "" },
    products: [
      { id: "p1", name: "Normal Water", price: 30, unit: "can", available: true, display_order: 1, description: "", area_prices: { a2: 35 } },
      { id: "p2", name: "Mineral Water", price: 40, unit: "can", available: true, display_order: 2, description: "" },
    ],
  }),
}));

import PlaceOrder from "../pages/public/PlaceOrder";
import { StaffLogin } from "../pages/public/Auth";

beforeEach(() => { vi.clearAllMocks(); mockAreas = []; });

describe("staff login", () => {
  it("shows validation errors and does not call the API when empty", async () => {
    render(<MemoryRouter><StaffLogin /></MemoryRouter>);
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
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
    await userEvent.type(screen.getByLabelText(/login id or mobile number/i), "9000000001");
    await userEvent.type(screen.getByLabelText(/^password/i), "secret-pass");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    await waitFor(() => expect(loginStaff).toHaveBeenCalledWith("9000000001", "secret-pass"));
    expect(await screen.findByText("ADMIN HOME")).toBeInTheDocument();
  });

  it("shows the server error for bad credentials", async () => {
    loginStaff.mockRejectedValue({ isAxiosError: true, response: { data: { error: { message: "Invalid credentials" } } } });
    render(<MemoryRouter><StaffLogin /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText(/login id or mobile number/i), "EMP001");
    await userEvent.type(screen.getByLabelText(/^password/i), "wrong");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(await screen.findByText(/invalid credentials/i)).toBeInTheDocument();
  });
});

describe("guest order form", () => {
  it("goes one step at a time and checks each step before moving on", async () => {
    post.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { error: { code: "X", message: "Server says no" } } } });
    render(<MemoryRouter><ToastProvider><PlaceOrder /></ToastProvider></MemoryRouter>);
    const next = () => userEvent.click(screen.getByRole("button", { name: /next/i }));

    await next();
    expect(await screen.findByText(/select at least one can/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /increase normal water/i }));
    await next();

    expect(await screen.findByText(/your name and mobile number/i)).toBeInTheDocument();
    await next();
    expect(await screen.findByText(/full name is required/i)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/your name/i), "Asha Verma");
    await userEvent.type(screen.getByLabelText(/mobile number/i), "9811122233");
    await next();

    expect(await screen.findByText(/where should we bring the water/i)).toBeInTheDocument();
    await next();
    expect(await screen.findByText(/house \/ plot number is required/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/ground floor/i)).toBeChecked(); // villagers need not choose a floor
    await userEvent.type(screen.getByLabelText(/house number/i), "12");
    await userEvent.type(screen.getByLabelText(/street \/ colony/i), "Shastri Nagar");
    await next();

    expect(await screen.findByText(/when should we bring it/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/as early as possible/i)).toBeChecked();
    await userEvent.click(screen.getByLabelText(/choose another day and time/i));
    expect((screen.getByLabelText(/^date/i) as HTMLInputElement).value).toBe("2026-12-11");
    expect((screen.getByLabelText(/^time/i) as HTMLInputElement).value).toBe("15:30");
    await next();

    expect(await screen.findByText(/check and confirm/i)).toBeInTheDocument();
    expect(screen.getByText(/Asha Verma, 9811122233/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /confirm order/i }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({
      customer: { name: "Asha Verma", mobile: "9811122233" },
      address: { house_no: "12", floor: "Ground", colony: "Shastri Nagar" },
      items: [{ product_id: "p1", quantity: 1 }],
      delivery_date: "2026-12-11", delivery_time: "15:30",
    });
    expect(await screen.findByText(/server says no/i)).toBeInTheDocument();
  });

  it("updates the estimated total as quantities change", async () => {
    render(<MemoryRouter><ToastProvider><PlaceOrder /></ToastProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole("button", { name: /increase normal water/i }));
    await userEvent.click(screen.getByRole("button", { name: /increase normal water/i }));
    await userEvent.click(screen.getByRole("button", { name: /increase mineral water/i }));
    expect(screen.getAllByText(/₹100/).length).toBeGreaterThan(0); // 2x30 + 1x40
  });

  it("asks the area first and uses that area's price", async () => {
    mockAreas = [{ id: "a1", name: "Old City" }, { id: "a2", name: "Gaon Rampura" }];
    render(<MemoryRouter><ToastProvider><PlaceOrder /></ToastProvider></MemoryRouter>);
    expect(screen.getByText(/step 1 of 6/i)).toBeInTheDocument();
    expect(screen.getByText(/which area do you live in/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(await screen.findByText(/choose your area/i)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Gaon Rampura"));
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(await screen.findByText(/how much water do you want/i)).toBeInTheDocument();
    expect(screen.getAllByText(/₹35/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/₹40/).length).toBeGreaterThan(0); // no area price: normal price
  });

  it("does not ask when there is only one area", async () => {
    mockAreas = [{ id: "a2", name: "Gaon Rampura" }];
    render(<MemoryRouter><ToastProvider><PlaceOrder /></ToastProvider></MemoryRouter>);
    expect(screen.getByText(/step 1 of 5/i)).toBeInTheDocument();
    expect(await screen.findByText(/₹35/)).toBeInTheDocument();
  });
});
