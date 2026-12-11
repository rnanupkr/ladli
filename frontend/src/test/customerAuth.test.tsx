import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const completeSession = vi.fn();
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: null, loading: false, completeSession }) }));
const post = vi.fn();
vi.mock("../services/api", async (orig) => ({ ...(await orig<any>()), post: (...a: any[]) => post(...a) }));
let loginMode: "password" | "otp" = "password";
let minLen: number | undefined = undefined;
vi.mock("../context/ConfigContext", () => ({
  useConfig: () => ({ ready: true, error: null, products: [], settings: { business_name: "Laadli", customer_login: loginMode, customer_password_min_length: minLen } }),
}));

import { CustomerAuth } from "../pages/public/Auth";

const renderAuth = (mode: "login" | "register") =>
  render(
    <MemoryRouter initialEntries={["/x"]}>
      <Routes><Route path="/x" element={<CustomerAuth mode={mode} />} /><Route path="/account" element={<p>ACCOUNT HOME</p>} /></Routes>
    </MemoryRouter>,
  );

beforeEach(() => { vi.clearAllMocks(); loginMode = "password"; minLen = undefined; });

describe("customer login without an OTP service", () => {
  it("accepts a mobile number OR a username with the same password (no OTP)", async () => {
    post.mockResolvedValue({ data: { access_token: "t", user: { role: "customer" } } });
    renderAuth("login");
    expect(screen.queryByText(/send otp/i)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/mobile number or username/i), "asha.v");
    await userEvent.type(screen.getByLabelText(/^password/i), "Customer#Pass1");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/auth/customer/login", { identifier: "asha.v", password: "Customer#Pass1" }));
    expect(await screen.findByText("ACCOUNT HOME")).toBeInTheDocument();
  });

  it("registration enforces password length and confirmation before calling the API", async () => {
    renderAuth("register");
    await userEvent.type(screen.getByLabelText(/your name/i), "Asha Verma");
    await userEvent.type(screen.getByLabelText(/mobile number/i), "9811122233");
    await userEvent.type(screen.getByLabelText(/^password/i), "short");
    await userEvent.click(screen.getByRole("button", { name: /create account/i }));
    expect(await screen.findByText(/at least 8 characters/i, { selector: "p" })).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("uses the server's minimum password length (4 while testing)", async () => {
    minLen = 4;
    post.mockResolvedValue({ data: { access_token: "t", user: { role: "customer" } } });
    renderAuth("register");
    expect(screen.getByText(/at least 4 characters/i)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/your name/i), "Asha Verma");
    await userEvent.type(screen.getByLabelText(/mobile number/i), "9811122233");
    await userEvent.type(screen.getByLabelText(/^password/i), "1234");
    await userEvent.type(screen.getByLabelText(/confirm password/i), "1234");
    await userEvent.click(screen.getByRole("button", { name: /create account/i }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/auth/customer/register", expect.objectContaining({ password: "1234" })));
  });

  it("registers when the form is valid", async () => {
    post.mockResolvedValue({ data: { access_token: "t", user: { role: "customer" } } });
    renderAuth("register");
    await userEvent.type(screen.getByLabelText(/your name/i), "Asha Verma");
    await userEvent.type(screen.getByLabelText(/mobile number/i), "9811122233");
    await userEvent.type(screen.getByLabelText(/username/i), "asha.v");
    await userEvent.type(screen.getByLabelText(/^password/i), "Customer#Pass1");
    await userEvent.type(screen.getByLabelText(/confirm password/i), "Customer#Pass1");
    await userEvent.click(screen.getByRole("button", { name: /create account/i }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/auth/customer/register", { name: "Asha Verma", mobile: "9811122233", username: "asha.v", email: null, password: "Customer#Pass1" }));
  });
});

describe("customer login with an OTP service", () => {
  it("still uses the OTP flow", () => {
    loginMode = "otp";
    renderAuth("login");
    expect(screen.getByRole("button", { name: /send otp/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^password/i)).not.toBeInTheDocument();
  });
});
