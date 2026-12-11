import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { StickyCta } from "../components/ui";
import { labelStackTables } from "../hooks/useStackTables";
import { FilterBar } from "../pages/admin/shared";
import { fmtAddress } from "../utils/format";

describe("mobile helpers", () => {
  it("labels stacked table cells from their column headers and marks action cells", () => {
    document.body.innerHTML = `<table class="stack"><thead><tr><th>Order</th><th>Amount</th><th>Actions</th></tr></thead>
      <tbody><tr><td>LE-1</td><td>Rs 10</td><td><button>Edit</button></td></tr></tbody></table>`;
    labelStackTables();
    const cells = document.querySelectorAll("td");
    expect(cells[1].getAttribute("data-label")).toBe("Amount");
    expect(cells[2].classList.contains("stack-actions")).toBe(true);
    expect(cells[1].classList.contains("stack-actions")).toBe(false);
  });

  it("marks button columns with a Hindi header through data-actions", () => {
    document.body.innerHTML = `<table class="stack"><thead><tr><th>नाम</th><th data-actions>काम</th></tr></thead>
      <tbody><tr><td>Asha</td><td><button>बदलें</button></td></tr></tbody></table>`;
    labelStackTables();
    const cells = document.querySelectorAll("td");
    expect(cells[1].classList.contains("stack-actions")).toBe(true);
    expect(cells[0].classList.contains("stack-actions")).toBe(false);
  });

  it("writes server addresses in the chosen language", () => {
    expect(fmtAddress("12, Shastri Nagar, Floor Ground, Near temple, Jaipur")).toBe("12, Shastri Nagar, Ground floor, Near temple, Jaipur");
    expect(fmtAddress("12, Shastri Nagar, Floor 2, Near Near temple, Jaipur", "hi")).toBe("12, Shastri Nagar, 2 मंज़िल, temple के पास, Jaipur");
    expect(fmtAddress("7, Vaishali Nagar, Floor Ground, Jaipur", "hi")).toBe("7, Vaishali Nagar, नीचे, Jaipur");
  });

  it("StickyCta renders the summary and the primary action", () => {
    render(<StickyCta summary={<b>3 cans</b>}><button>Review order</button></StickyCta>);
    expect(screen.getByText("3 cans")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review order" })).toBeInTheDocument();
  });

  it("FilterBar exposes a toggle button for phones", async () => {
    render(<FilterBar><label>Name<input /></label></FilterBar>);
    const toggle = screen.getByRole("button", { name: /filters/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });
});
