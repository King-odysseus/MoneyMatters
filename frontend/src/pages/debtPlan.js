// How long debts take to clear. Every month each debt gains interest and gets
// its minimum payment; whatever is spare goes to one debt at a time.
const MAX_MONTHS = 600;

const order = {
  // Highest rate first costs the least; smallest balance first clears one soonest.
  rate: (a, b) => b.rate - a.rate || a.balance - b.balance,
  balance: (a, b) => a.balance - b.balance || b.rate - a.rate,
};

/** debts: [{ id, name, balance, rate (yearly %), minimum }].
 * Returns { months, interest, cleared: [{ id, name, month }] }; months is null
 * when the payments never catch up with the interest. */
export function planDebts(debts, extra = 0, method = "rate") {
  const open = debts.filter((d) => d.balance > 0).map((d) => ({ ...d }));
  // The same total goes out every month, so a finished debt frees its minimum.
  const budget = open.reduce((sum, d) => sum + d.minimum, 0) + extra;
  const cleared = [];
  let interest = 0;
  for (let month = 1; open.length && month <= MAX_MONTHS; month += 1) {
    for (const d of open) {
      const charge = (d.balance * d.rate) / 1200;
      d.balance += charge;
      interest += charge;
    }
    let money = budget;
    for (const d of open) {
      const paid = Math.min(d.minimum, d.balance, money);
      d.balance -= paid;
      money -= paid;
    }
    for (const d of [...open].sort(order[method])) {
      const paid = Math.min(money, d.balance);
      d.balance -= paid;
      money -= paid;
    }
    for (let i = open.length - 1; i >= 0; i -= 1) {
      if (open[i].balance < 0.005) cleared.push({ id: open[i].id, name: open.splice(i, 1)[0].name, month });
    }
  }
  return { months: open.length ? null : cleared.reduce((m, c) => Math.max(m, c.month), 0), interest, cleared };
}

export function monthsText(months) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const part = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (!years) return part(rest, "month");
  return rest ? `${part(years, "year")} ${part(rest, "month")}` : part(years, "year");
}
