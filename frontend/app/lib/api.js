const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export function apiUrl(path) {
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function getApiErrorMessage(error, fallback) {
  const payload = error?.response?.data;

  if (typeof Blob !== "undefined" && payload instanceof Blob) {
    const text = await payload.text();
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed.detail === "string") {
        return parsed.detail;
      }
    } catch {
      if (text.trim()) {
        return text;
      }
    }
  }

  if (typeof payload?.detail === "string") {
    return payload.detail;
  }

  return error?.message && error.message !== "Network Error"
    ? error.message
    : fallback;
}
