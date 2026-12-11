import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "../../i18n";

let mockUser: any = null;
vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: mockUser, loading: false }) }));
vi.mock("../../context/ConfigContext", () => ({
  useConfig: () => ({ settings: { business_name: "Laadli Enterprises", contact_number: "9876543210", whatsapp_number: "9876543210" } }),
}));

import { AdminHelp, CustomerHelp, EmployeeHelp, PublicHelp } from "./Help";

const view = (ui: JSX.Element) => render(<MemoryRouter>{ui}</MemoryRouter>);
beforeEach(() => { mockUser = null; });

describe("Help pages", () => {
  it("shows the customer topics and no owner/staff help when logged out", () => {
    view(<PublicHelp />);
    expect(screen.getByText("Order water")).toBeInTheDocument();
    expect(screen.getByText("Pay for your order")).toBeInTheDocument();
    expect(screen.getByText("Water every day")).toBeInTheDocument();
    expect(screen.queryByText("Check payments")).not.toBeInTheDocument();
    expect(screen.queryByText("Give deliveries to staff")).not.toBeInTheDocument();
    expect(screen.queryByText(/Open help for/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Call 9876543210/ })).toHaveAttribute("href", "tel:9876543210");
    expect(screen.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", "https://wa.me/919876543210");
  });

  it("shows a button to the owner help for an admin, and to staff help for an employee", () => {
    mockUser = { role: "admin" };
    const a = view(<PublicHelp />);
    expect(screen.getByRole("link", { name: "Open help for the owner (admin)" })).toHaveAttribute("href", "/admin/help");
    a.unmount();
    mockUser = { role: "employee" };
    view(<PublicHelp />);
    expect(screen.getByRole("link", { name: "Open help for delivery staff" })).toHaveAttribute("href", "/employee/help");
    expect(screen.queryByText(/owner \(admin\)/)).not.toBeInTheDocument();
  });

  it("does not show a help button to a customer", () => {
    mockUser = { role: "customer" };
    view(<PublicHelp />);
    expect(screen.queryByText(/Open help for/)).not.toBeInTheDocument();
  });

  it("renders each role's own topics", () => {
    const c = view(<CustomerHelp />);
    expect(screen.getByText("Cancel an order")).toBeInTheDocument();
    c.unmount();
    const a = view(<AdminHelp />);
    expect(screen.getByText("New orders to approve")).toBeInTheDocument();
    expect(screen.getByText("Areas and their prices")).toBeInTheDocument();
    a.unmount();
    view(<EmployeeHelp />);
    expect(screen.getByText("At the customer's door")).toBeInTheDocument();
  });

  it("puts the exact button names into the steps (in English and Hindi)", () => {
    view(<CustomerHelp />);
    expect(screen.getByText(/Then tap “Confirm order”\./)).toBeInTheDocument();
    expect(translate("Check everything. Then tap {button}.", { button: "“ऑर्डर पक्का करें”" }, "hi")).toBe("सब ठीक से देखें। फिर “ऑर्डर पक्का करें” दबाएँ।");
  });
});
