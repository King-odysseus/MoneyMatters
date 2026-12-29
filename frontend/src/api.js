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

export async function api(path, { method = "GET", body, params } = {}) {
  let url = path;
  if (params) {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""),
    );
    if (qs.toString()) url += (url.includes("?") ? "&" : "?") + qs.toString();
  }
  const headers = { Accept: "application/json" };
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