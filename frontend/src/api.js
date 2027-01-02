// Small fetch wrapper around the Django API.
//
// Session auth needs the CSRF cookie echoed back on every unsafe request,
// and a 401 means "signed out" everywhere (the auth class in
// accounts/authentication.py forces that), so both live here once.

function getCookie(name) {
  const match = document.cookie.match(new RegExp("(^|;\\s*)" + name + "=([^;]*)"));
  return match ? decodeURIComponent(match[2]) : null;
}

export class ApiError extends Error {
  constructor(status, body) {
    // Surface the first field error when DRF sends one, else the detail.
    let message = body && body.detail;
    if (!message && body && typeof body === "object") {
      const first = Object.values(body)[0];
      message = Array.isArray(first) ? first[0] : String(first ?? "");
    }
    super(message || `Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

// A reply written as it goes: one JSON object a line, ending with the saved
// {turn} or an {error}.
async function readStream(res, onDelta) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  for (;;) {
    const { value, done } = await reader.read();
    pending += decoder.decode(value, { stream: !done });
    const lines = pending.split("\n");
    pending = lines.pop();
    for (const line of lines) {
      const part = JSON.parse(line);
      if (part.turn) return part.turn;
      if (part.error) throw new ApiError(502, { detail: part.error });
      if (part.delta) onDelta(part.delta);
    }
    if (done) throw new ApiError(502, { detail: "The answer was cut off. Ask again." });
  }
}

// `onDelta` asks for a streamed reply; the server may still answer in one piece.
export async function api(path, { method = "GET", body, params, onDelta } = {}) {
  let url = path;
  if (params) {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""),
    );
    if (qs.toString()) url += (url.includes("?") ? "&" : "?") + qs.toString();
  }
  const headers = { Accept: onDelta ? "application/x-ndjson, application/json" : "application/json" };
  // Every unsafe method needs the CSRF cookie echoed back, even with no body
  // (sign-out posts empty). Skipping it makes Django reject the request 403.
  if (method !== "GET" && method !== "HEAD") {
    headers["X-CSRFToken"] = getCookie("csrftoken") || "";
  }
  let payload;
  if (body !== undefined) {
    if (body instanceof FormData) {
      // The file upload (database restore) goes as multipart: the browser
      // must set the Content-Type itself, including the boundary.
      payload = body;
    } else {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
  }
  const res = await fetch(url, {
    method,
    headers,
    body: payload,
    credentials: "same-origin",
  });
  if (res.status === 204) return null;
  if (res.ok && res.headers.get("Content-Type")?.startsWith("application/x-ndjson")) {
    return readStream(res, onDelta);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const get = (path, params) => api(path, { params });
export const post = (path, body) => api(path, { method: "POST", body });
export const patch = (path, body) => api(path, { method: "PATCH", body });
export const put = (path, body) => api(path, { method: "PUT", body });
export const del = (path) => api(path, { method: "DELETE" });

// Formatting helpers shared by every page.
// The household's base currency is set once at app start (see App.jsx);
// until then, and for anything shown before it loads, GBP is the fallback.
let baseCurrency = "GBP";

export function setBaseCurrency(code) {
  baseCurrency = code || "GBP";
}

const currency = (value, code) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: code || baseCurrency,
    maximumFractionDigits: Number.isInteger(Number(value)) ? 0 : 2,
  }).format(Number(value ?? 0));

const signedMoney = (value, code) => {
  const n = Number(value ?? 0);
  return (n < 0 ? "-" : "") + currency(Math.abs(n), code);
};

export { currency, signedMoney };
// Some lists are paginated ({results, next}) and some are plain arrays;
// follow `next` so a screen never silently shows only the first 50 rows.
export async function getAllPages(path) {
  const rows = [];
  let next = `${path}${path.includes("?") ? "&" : "?"}page_size=1000`;
  while (next) {
    const page = await get(next);
    if (Array.isArray(page)) return page;
    rows.push(...page.results);
    // DRF sends an absolute URL; keep only the part the dev proxy understands.
    next = page.next ? new URL(page.next).pathname + new URL(page.next).search : null;
  }
  return rows;
}

// Built from the parts so a plain YYYY-MM-DD never shifts a day with the timezone.
export function formatDate(iso, options = { day: "numeric", month: "short", year: "numeric" }) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", options);
}

export function toIsoDate(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Financial year Y starts in `startMonth` of calendar year Y.
export function currentFinancialYear(startMonth = 1) {
  const now = new Date();
  return now.getMonth() + 1 >= startMonth ? now.getFullYear() : now.getFullYear() - 1;
}
