// Shared tab bar for the three money pages. The routes stay separate
// (/transactions, /income, /expenses), so the tabs navigate with the router
// and read the current one from the address instead of holding their own state.
import { useLocation, useNavigate } from "react-router-dom";
import { Tab, Tabs } from "@heroui/react";

const PATHS = {
  all: "/transactions",
  income: "/income",
  expenses: "/expenses",
};

export default function MoneyTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const selected = Object.keys(PATHS).find((key) => PATHS[key] === pathname) ?? "all";

  return (
    <Tabs aria-label="Money pages" radius="full" selectedKey={selected}
      onSelectionChange={(key) => navigate(PATHS[String(key)])}
      className="mb-4 w-full min-w-0 max-w-full"
      classNames={{ tabList: "flex-nowrap overflow-x-auto", base: "max-w-full" }}>
      <Tab key="all" title="All entries" />
      <Tab key="income" title="Income" />
      <Tab key="expenses" title="One-off spending" />
    </Tabs>
  );
}