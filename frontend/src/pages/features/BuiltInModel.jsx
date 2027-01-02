// The model that runs inside the app: download it once, then use or remove it.
import { useEffect, useState } from "react";
import { Button, Progress } from "@heroui/react";
import { del, get, post, put } from "../../api";
import { ErrorNote } from "./shared";
import { confirmDialog } from "../../components/confirm";

const gigabytes = (bytes) => `${(bytes / 1e9).toFixed(1)} GB`;

// `inUse` is whether it answers now; `onChange` reloads the assistant settings.
export function BuiltInModel({ inUse, onChange }) {
  const [model, setModel] = useState(null);
  const [error, setError] = useState("");
  const working = model?.state === "downloading" || model?.state === "checking";

  useEffect(() => {
    get("/api/assistant/builtin/").then(setModel).catch((e) => setError(e.message));
  }, [inUse]);

  useEffect(() => {
    if (!working) return;
    const timer = setInterval(async () => {
      try {
        const next = await get("/api/assistant/builtin/");
        setModel(next);
        // Finished: it is now the model that answers.
        if (next.state === "idle" && next.downloaded) onChange();
      } catch (e) {
        setError(e.message);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [working, onChange]);

  async function run(request, after) {
    setError("");
    try {
      setModel(await request());
      after?.();
    } catch (e) {
      setError(e.message);
    }
  }

  async function remove() {
    if (!(await confirmDialog("Remove the downloaded AI model from this computer?"))) return;
    run(() => del("/api/assistant/builtin/"), onChange);
  }

  if (!model) return <ErrorNote message={error} className="mb-0" />;
  const size = gigabytes(model.size);

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-divider p-4">
      <div>
        <p className="font-semibold">Built-in model ({model.name})</p>
        <p className="text-sm text-default-500">
          Runs on this computer: after one download of {size} it needs no internet and your figures stay here.
          It needs about 6 GB of free memory, and an answer can take a minute or more.
        </p>
      </div>
      {working && (
        <Progress aria-label="Model download" value={model.state === "checking" ? 100 : (model.done / model.size) * 100}
          isIndeterminate={model.state === "checking"}
          label={model.state === "checking" ? "Checking the file..." : `${gigabytes(model.done)} of ${size}`} />
      )}
      {inUse && !working && <p className="text-sm">In use.</p>}
      <div className="flex flex-wrap gap-2">
        {model.state === "downloading" && (
          <Button variant="flat" radius="full" onPress={() => run(() => put("/api/assistant/builtin/"))}>Pause</Button>
        )}
        {!working && !inUse && (
          <Button color="primary" radius="full"
            onPress={() => run(() => post("/api/assistant/builtin/"), model.downloaded ? onChange : undefined)}>
            {model.downloaded ? "Use it" : model.done ? "Carry on downloading" : `Download (${size})`}
          </Button>
        )}
        {!working && (model.downloaded || model.done > 0) && (
          <Button variant="light" color="danger" radius="full" onPress={remove}>Remove download</Button>
        )}
      </div>
      <ErrorNote message={error || model.error} className="mb-0" />
    </div>
  );
}
