import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { digitsOnly, PhoneInput } from "../components/PhoneInput";
import { Field } from "../components/ui";

const get = vi.fn();
vi.mock("../services/api", async (orig) => ({ ...(await orig<any>()), get: (...a: any[]) => get(...a), post: vi.fn() }));
vi.mock("../context/ConfigContext", () => ({ useConfig: () => ({ settings: { contact_number: "" }, products: [], areas: [], ready: true }) }));

import Track from "../pages/public/Track";

beforeEach(() => vi.clearAllMocks());

describe("phone numbers", () => {
  it("keeps only digits", () => {
    expect(digitsOnly("98a76-543 210")).toBe("9876543210");
    expect(digitsOnly("+91 98765 43210")).toBe("9876543210");
    expect(digitsOnly("09876543210")).toBe("9876543210");
    expect(digitsOnly("98765432101234")).toBe("9876543210");
  });
  it("does not let letters be typed or pasted", async () => {
    render(<Field label="Mobile number"><PhoneInput /></Field>);
    const box = screen.getByLabelText(/mobile number/i) as HTMLInputElement;
    await userEvent.type(box, "98ab76-x5");
    expect(box.value).toBe("98765");
    await userEvent.clear(box);
    await userEvent.click(box);
    await userEvent.paste("+91 98765 43210");
    expect(box.value).toBe("9876543210");
  });
});

function app() {
  return render(
    <MemoryRouter initialEntries={["/track"]}>
      <Routes>
        <Route path="/track" element={<Track />} />
        <Route path="/track/order/:ref" element={<p>STATUS PAGE</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
const row = (n: number) => ({ id: `o${n}`, order_ref: `LE-20261211-00000${n}`, status: "CONFIRMED", delivery_status: "ASSIGNED", delivery_date: "2026-12-12", total_cans: n });

describe("find my order by number", () => {
  it("opens the order straight away when only one matches", async () => {
    get.mockResolvedValue({ data: [row(1)], meta: { more: false } });
    app();
    await userEvent.type(screen.getByLabelText(/order number or link/i), "000001");
    await userEvent.click(screen.getByRole("button", { name: /see order/i }));
    expect(await screen.findByText("STATUS PAGE")).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/public/orders/search", { q: "000001" });
  });

  it("lists every match when there are several, and each one can be opened", async () => {
    get.mockResolvedValue({ data: [row(2), row(1)], meta: { more: false } });
    app();
    await userEvent.type(screen.getByLabelText(/order number or link/i), "2026");
    await userEvent.click(screen.getByRole("button", { name: /see order/i }));
    expect(await screen.findByText(/2 orders found/i)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /LE-20261211/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole("link", { name: /LE-20261211-000001/ }));
    expect(await screen.findByText("STATUS PAGE")).toBeInTheDocument();
  });

  it("says so when nothing matches, and does not search for fewer than 3 characters", async () => {
    get.mockResolvedValue({ data: [], meta: { more: false } });
    app();
    await userEvent.type(screen.getByLabelText(/order number or link/i), "12");
    await userEvent.click(screen.getByRole("button", { name: /see order/i }));
    expect(await screen.findByText(/at least 3 letters or digits/i)).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/order number or link/i), "9");
    await userEvent.click(screen.getByRole("button", { name: /see order/i }));
    await waitFor(() => expect(screen.getByText(/no order found/i)).toBeInTheDocument());
  });
});
