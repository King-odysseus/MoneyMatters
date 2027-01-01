import { describe, expect, it } from "vitest";
import { planDebts } from "./pages/debtPlan";
import { addMonths } from "./pages/Renewals";

describe("Debt payoff", () => {
  const debts = [
    { id: 1, name: "Card", balance: 1000, rate: 24, minimum: 50 },
    { id: 2, name: "Loan", balance: 500, rate: 6, minimum: 50 },
  ];

  it("clears sooner and cheaper with extra money", () => {
    const usual = planDebts(debts);
    const extra = planDebts(debts, 100);
    expect(extra.months).toBeLessThan(usual.months);
    expect(extra.interest).toBeLessThan(usual.interest);
    expect(planDebts(debts, 100, "balance").cleared[0].name).toBe("Loan");
  });

  it("says when the payments never catch up", () => {
    expect(planDebts([{ id: 1, name: "Card", balance: 1000, rate: 24, minimum: 10 }]).months).toBeNull();
  });
});

describe("Renewed date", () => {
  it("keeps the day, pulled back in a shorter month", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2027-03-15", 12)).toBe("2028-03-15");
  });
});
