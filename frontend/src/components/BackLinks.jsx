// The way back from a page. A checklist that sends you elsewhere is remembered
// until you return to it; otherwise this is a plain Back button, which the
// desktop app needs because its window has no browser toolbar.
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@heroui/react";
import { IconChevronLeft } from "./icons";

const KEY = "mm-return";

export function rememberReturn(to, label) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ to, label }));
  } catch {
    /* storage unavailable: the plain Back button still works */
  }
}

function readReturn() {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY));
    // Only an address inside the app is ever followed.
    return value?.to?.startsWith("/") ? value : null;
  } catch {
    return null;
  }
}

export default function BackLinks() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [, setDismissed] = useState(0);
  const target = readReturn();
  const arrived = target?.to.split("?")[0] === pathname;

  function forget() {
    sessionStorage.removeItem(KEY);
    setDismissed((n) => n + 1);
  }

  useEffect(() => {
    if (arrived) sessionStorage.removeItem(KEY);
  }, [arrived]);

  if (target && !arrived) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2 pr-14 md:pr-0">
        <Button as={Link} to={target.to} size="sm" color="primary" variant="flat" radius="full"
          startContent={<IconChevronLeft className="h-4 w-4" />}>
          Back to {target.label}
        </Button>
        <Button size="sm" variant="light" radius="full" className="text-default-500" onPress={forget}>Dismiss</Button>
      </div>
    );
  }

  // idx counts the pages visited inside the app, so Back never leaves it.
  if (pathname === "/" || !(window.history.state?.idx > 0)) return null;
  return (
    <div className="mb-3">
      <Button size="sm" variant="light" radius="full" className="text-default-500" onPress={() => navigate(-1)}
        startContent={<IconChevronLeft className="h-4 w-4" />}>
        Back
      </Button>
    </div>
  );
}
