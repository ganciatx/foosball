export type ParamType = "string" | "number" | "boolean" | "enum";

export type QueryParam = {
  name: string;
  type: ParamType;
  required?: boolean;
  options?: readonly string[];
  placeholder?: string;
  help?: string;
  /** Substituted into `{name}` in the endpoint path instead of the query string. */
  inPath?: boolean;
};

export type Endpoint = {
  id: string;
  family: string;
  path: string;
  summary: string;
  /** "aggregate" endpoints are served by our own aggregation API (server/), not CFBD directly. */
  source?: "cfbd" | "aggregate";
  params: QueryParam[];
  sample?: Record<string, string>;
};

export type RequestResult = {
  status: number;
  durationMs: number;
  byteLength: number;
  url: string;
  body: unknown;
  rawText: string;
};
