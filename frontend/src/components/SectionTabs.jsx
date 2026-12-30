// Tabs for the pages that share a sidebar link. Each tab is a real route, so the
// tabs navigate with the router and read the current one from the address.
import { useLocation, useNavigate } from "react-router-dom";
import { Tab, Tabs } from "@heroui/react";
import { sectionFor } from "./nav";

export default function SectionTabs({ hidden = [] }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const section = sectionFor(pathname);
  if (!section) return null;
  // The page you are on keeps its tab even if it was hidden from the menu.
  const pages = section.pages.filter((p) => p.to === pathname || !hidden.includes(p.to));
  if (pages.length < 2) return null;

  return (
    // Underlined, so these read differently from the pill tabs inside a page.
    <Tabs aria-label={`${section.label} pages`} variant="underlined" color="primary" selectedKey={pathname}
      onSelectionChange={(key) => { if (key !== pathname) navigate(String(key)); }}
      className="mb-4 w-full min-w-0 max-w-full pr-14 md:pr-0"
      classNames={{ tabList: "flex-nowrap overflow-x-auto", base: "max-w-full" }}>
      {pages.map((p) => <Tab key={p.to} title={p.label} />)}
    </Tabs>
  );
}
