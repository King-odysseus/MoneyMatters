import { useState } from "react";
import { Button, Card, CardBody, Chip, Input, Tab, Tabs } from "@heroui/react";
import { Empty, ErrorNote, Loading, PageHead, useLoad } from "../components/ui";

const ACTION_COLOR = { created: "success", changed: "primary", deleted: "danger" };
const ACTION_LABEL = { created: "Added", changed: "Changed", deleted: "Deleted" };

// Stored field names read like code; spaces make them readable.
const words = (text) => String(text).replace(/_/g, " ");

function show(value) {
  if (value === null || value === undefined || value === "") return "nothing";
  if (typeof value === "boolean") return value ? "yes" : "no";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export default function History() {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [action, setAction] = useState("all");
  const params = new URLSearchParams({ page });
  if (query.trim()) params.set("q", query.trim());
  if (action !== "all") params.set("action", action);
  const { data, error, reload } = useLoad(`/api/history/?${params}`);

  return (
    <>
      <PageHead title="Change history" sub="Who added, changed or deleted what, newest first." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input className="max-w-xs" label="Search" placeholder="Name, person or kind" value={query} isClearable
          radius="full" onValueChange={(v) => { setQuery(v); setPage(1); }} />
        <Tabs aria-label="Kind of change" radius="full" selectedKey={action}
          onSelectionChange={(k) => { setAction(String(k)); setPage(1); }}>
          <Tab key="all" title="All" />
          <Tab key="created" title="Added" />
          <Tab key="changed" title="Changed" />
          <Tab key="deleted" title="Deleted" />
        </Tabs>
      </div>
      <ErrorNote message={error} onRetry={reload} />
      {!data && !error && <Loading label="Loading history..." />}

      {data && (data.results.length === 0 ? (
        <Empty title="Nothing to show">Changes to your household records are listed here.</Empty>
      ) : (
        <Card shadow="md" radius="lg">
          <CardBody className="gap-1 p-4">
            {data.results.map((row) => (
              <div key={row.id} className="flex flex-col gap-1 rounded-xl px-2 py-2 hover:bg-default-100">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip size="sm" variant="flat" color={ACTION_COLOR[row.action] || "default"}>
                    {ACTION_LABEL[row.action] || row.action}
                  </Chip>
                  <span className="min-w-0 flex-1 break-words font-semibold">{row.label}</span>
                  <span className="text-xs text-default-500">
                    {words(row.type)} · {row.who || "Unknown"} · {new Date(row.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </div>
                {row.action === "changed" && Object.entries(row.changes || {}).map(([field, [before, after]]) => (
                  <p key={field} className="break-words text-sm text-default-500">
                    {words(field)}: {show(before)} to <span className="text-foreground">{show(after)}</span>
                  </p>
                ))}
              </div>
            ))}
          </CardBody>
        </Card>
      ))}

      {(page > 1 || data?.next) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-sm text-default-500">
          <Button size="sm" variant="bordered" radius="full" isDisabled={page === 1} onPress={() => setPage(page - 1)}>Newer</Button>
          <span>Page {page}</span>
          <Button size="sm" variant="bordered" radius="full" isDisabled={!data?.next} onPress={() => setPage(page + 1)}>Older</Button>
        </div>
      )}
    </>
  );
}
