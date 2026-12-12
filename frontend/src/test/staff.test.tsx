import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/Toast";

const post = vi.fn(async () => ({ data: { saved: 2, unchanged: 0, salary_already_paid: [] } }));
let past = false;
const row = (id: string, name: string, extra: any = {}) => ({
  employee_id: id, name, code: name.toLowerCase(), duty_start: "09:00", duty_end: "22:00", photo_file_id: null, state: "NOT_YET", marked: false,
  arrival_time: null, late_minutes: null, leave_reason: null, suggested: "PRESENT", kind: "WORKING", ...extra,
});
const get = vi.fn(async (url: string) => {
  if (url === "/admin/attendance/day") {
    return { data: { date: "2026-12-12", kind: "WORKING", holiday_name: null, is_today: !past, is_past: past, can_mark: true, grace_minutes: 60,
      rows: [row("e1", "Raju"), row("e2", "Vishal"), row("e3", "Sahil", { suggested: "ABSENT", leave_reason: "Fever" })], summary: {} } };
  }
  return { data: [] };
});
vi.mock("../services/api", async (orig) => ({
  ...(await orig<any>()),
  get: (...a: any[]) => (get as any)(...a),
  post: (...a: any[]) => (post as any)(...a),
}));

import Attendance from "../pages/admin/staff/Attendance";

const open = async () => {
  render(<MemoryRouter><ToastProvider><Attendance /></ToastProvider></MemoryRouter>);
  await screen.findByText("Raju");
};
const personCard = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

beforeEach(() => { vi.clearAllMocks(); past = false; localStorage.setItem("le_lang", "en"); });

describe("marking attendance for everyone on one page", () => {
  it("starts with everyone present, a person on leave as absent, and saves the whole page", async () => {
    await open();
    expect(within(personCard("Sahil")).getByText(/Leave: Fever/)).toBeInTheDocument();
    expect(within(personCard("Raju")).getByRole("radio", { name: /present/i })).toBeChecked();
    expect(within(personCard("Sahil")).getByRole("radio", { name: /absent/i })).toBeChecked();
    await userEvent.click(within(personCard("Vishal")).getByRole("radio", { name: /half day/i }));
    await userEvent.click(screen.getByRole("button", { name: /save attendance/i }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/admin/attendance/day", {
      day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      entries: [
        { employee_id: "e1", status: "PRESENT", arrival_time: null },
        { employee_id: "e2", status: "HALF_DAY", arrival_time: null },
        { employee_id: "e3", status: "ABSENT", arrival_time: null },
      ],
      confirm_past_1: false, confirm_past_2: false,
    });
  });

  it("takes the arrival time, suggests a half day when more than 1 hour late, and lets the admin decide", async () => {
    await open();
    const card = personCard("Raju");
    await userEvent.click(within(card).getByRole("radio", { name: /came at/i }));
    fireEvent.change(within(card).getByLabelText(/time of coming/i), { target: { value: "11:20" } });
    expect(within(card).getByText(/140 minutes late \(more than 60 minutes\)/i)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /^half day$/i })).toHaveClass("bg-amber-500");   // suggested
    await userEvent.click(within(card).getByRole("button", { name: /^full day$/i }));                // the admin decides: full day
    await userEvent.click(screen.getByRole("button", { name: /save attendance/i }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect((post.mock.calls[0] as any[])[1].entries[0]).toEqual({ employee_id: "e1", status: "PRESENT", arrival_time: "11:20" });
  });

  it("within the 1 hour grace the time is full day", async () => {
    await open();
    const card = personCard("Vishal");
    await userEvent.click(within(card).getByRole("radio", { name: /came at/i }));
    fireEvent.change(within(card).getByLabelText(/time of coming/i), { target: { value: "09:45" } });
    expect(within(card).getByText(/45 minutes late \(within 60 minutes\)/i)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /^full day$/i })).toHaveClass("bg-emerald-600");
  });
});

describe("changing a past day", () => {
  it("asks twice and sends nothing before the second yes", async () => {
    past = true;
    await open();
    await userEvent.click(within(personCard("Raju")).getByRole("radio", { name: /absent/i }));
    await userEvent.click(screen.getByRole("button", { name: /save attendance/i }));
    expect(await screen.findByText(/this is about a day that has already passed/i)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /yes, continue/i }));
    expect(await screen.findByText(/last check/i)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /yes, save the change/i }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect((post.mock.calls[0] as any[])[1]).toMatchObject({ confirm_past_1: true, confirm_past_2: true });
  });

  it("going back at the first question sends nothing", async () => {
    past = true;
    await open();
    await userEvent.click(within(personCard("Raju")).getByRole("radio", { name: /half day/i }));
    await userEvent.click(screen.getByRole("button", { name: /save attendance/i }));
    await userEvent.click(await screen.findByRole("button", { name: /no, go back/i }));
    expect(post).not.toHaveBeenCalled();
  });
});
