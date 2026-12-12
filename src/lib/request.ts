import type { Endpoint, RequestResult } from "../types";

const CFBD_ORIGIN = "https://api.collegefootballdata.com";
const KEY_STORAGE = "cfbd-api-key";
const AGG_URL_STORAGE = "aggregate-api-url";
const AGG_KEY_STORAGE = "aggregate-api-key";

/** Dev-server mount point for the in-process aggregation API (see vite.config.ts). */
export const DEV_AGGREGATE_BASE = "/profile-api";

/** Build the local proxy URL. Empty params are omitted. */
export function buildProxyUrl(path: string, params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      search.set(key, trimmed);
    }
  }
  const query = search.toString();
  const base = import.meta.env.PROD ? CFBD_ORIGIN : "/cfbd";
  return `${base}${path}${query ? `?${query}` : ""}`;
}

function readStorage(name: string): string {
  try {
    return localStorage.getItem(name) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
  } catch {
    // storage unavailable; value stays in memory only
  }
}

/** Static hosting has no proxy, so production builds call CFBD directly with a user-supplied key. */
export const getStoredKey = () => readStorage(KEY_STORAGE);
export const storeKey = (key: string) => writeStorage(KEY_STORAGE, key);

/** Production builds reach a deployed aggregation API with a user-supplied URL and consumer key. */
export const getAggregateUrl = () => readStorage(AGG_URL_STORAGE);
export const storeAggregateUrl = (url: string) => writeStorage(AGG_URL_STORAGE, url);
export const getAggregateKey = () => readStorage(AGG_KEY_STORAGE);
export const storeAggregateKey = (key: string) => writeStorage(AGG_KEY_STORAGE, key);

/** Build the aggregation API URL: `{name}` path params are substituted, the rest go in the query string. */
export function buildAggregateUrl(endpoint: Endpoint, params: Record<string, string>, base: string): string {
  const pathNames = new Set(endpoint.params.filter((param) => param.inPath).map((param) => param.name));
  const path = endpoint.path.replace(/\{(\w+)\}/g, (_match, name: string) =>
    encodeURIComponent((params[name] ?? "").trim()),
  );
  const query: Record<string, string> = {};
  for (const [name, value] of Object.entries(params)) {
    if (!pathNames.has(name)) {
      query[name] = value;
    }
  }
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value.trim().length > 0) {
      search.set(name, value.trim());
    }
  }
  const qs = search.toString();
  return `${base.replace(/\/+$/, "")}${path}${qs ? `?${qs}` : ""}`;
}

async function execute(url: string, headers?: Record<string, string>): Promise<RequestResult> {
  const started = performance.now();
  const response = await fetch(url, { headers });
  const rawText = await response.text();
  const durationMs = Math.round(performance.now() - started);

  let body: unknown = rawText;
  try {
    body = rawText.length > 0 ? JSON.parse(rawText) : null;
  } catch {
    body = rawText;
  }

  return {
    status: response.status,
    durationMs,
    byteLength: new TextEncoder().encode(rawText).length,
    url,
    body,
    rawText,
  };
}

export async function fetchCfbd(path: string, params: Record<string, string>): Promise<RequestResult> {
  const url = buildProxyUrl(path, params);
  const key = import.meta.env.PROD ? getStoredKey().trim() : "";
  return execute(url, key ? { Authorization: `Bearer ${key}`, Accept: "application/json" } : undefined);
}

export async function fetchAggregate(endpoint: Endpoint, params: Record<string, string>): Promise<RequestResult> {
  if (!import.meta.env.PROD) {
    // The dev server hosts the API in-process and attaches the consumer key itself.
    return execute(buildAggregateUrl(endpoint, params, DEV_AGGREGATE_BASE));
  }
  const base = getAggregateUrl().trim();
  if (!base) {
    throw new Error("Enter the Aggregation API URL above (e.g. https://api.example.com).");
  }
  const key = getAggregateKey().trim();
  return execute(buildAggregateUrl(endpoint, params, base), key ? { "X-API-Key": key, Accept: "application/json" } : undefined);
}

/** Send any catalog endpoint to wherever it is served. */
export function fetchEndpoint(endpoint: Endpoint, params: Record<string, string>): Promise<RequestResult> {
  return endpoint.source === "aggregate" ? fetchAggregate(endpoint, params) : fetchCfbd(endpoint.path, params);
}

export function countRecords(body: unknown): number | null {
  return Array.isArray(body) ? body.length : null;
}
