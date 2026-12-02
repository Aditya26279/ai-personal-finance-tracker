export type Currency = "INR" | "USD" | "EUR" | "GBP";
export type Theme = "light" | "dark" | "system";
export type Profile = {
  id: number;
  name: string;
  email: string;
  demo: boolean;
  currency: Currency;
  theme: Theme;
  can_retrain: boolean;
  ledger_timezone: string;
};
export type Transaction = {
  id: number;
  title: string;
  description: string;
  notes: string;
  kind: "income" | "expense";
  amount: number;
  category: string;
  currency: Currency;
  payment: string;
  day: string;
  recurring: boolean;
  dismissed: boolean;
};
export type Budget = {
  id: number;
  month: string;
  category: string;
  amount: number;
  spent: number;
  remaining: number;
  utilization: number;
  status: string;
  predicted: number | null;
  projected_overrun: number | null;
};
export type Goal = {
  id: number;
  title: string;
  target: string;
  amount: number;
  saved: number;
  remaining: number;
  progress: number;
  required: number;
  projected: string | null;
  contributions: { id: number; amount: number; day: string }[];
};
export type Insight = {
  key: string;
  kind: string;
  title: string;
  detail: string;
  read?: boolean;
};
export type Flow = {
  period: string;
  income: number;
  expense: number;
  savings?: number;
};
export type Point = { period: string; actual: number; predicted: number };
export type Forecast = {
  estimate: number | null;
  lower?: number;
  upper?: number;
  method: string;
  history: number;
  points: Point[];
  comparison: { name: string; mae: number; rmse: number; r2: number | null }[];
  importance?: { name: string; weight: number }[];
  train_size?: number;
  validation_size?: number;
  test_size?: number;
  test_metrics?: { mae: number; rmse: number; r2: number | null };
};
export type Predictions = {
  monthly: Forecast;
  weekly: Forecast;
  savings: number | null;
  trained_at: string | null;
  next_month: string;
  next_week?: string;
  categories: {
    category: string;
    estimate: number;
    lower: number;
    upper: number;
    method: string;
  }[];
  budgets: Budget[];
};
export type Dashboard = {
  balance: number;
  income: number;
  expense: number;
  savings: number;
  savings_rate: number | null;
  remaining_budget: number | null;
  forecast: number | null;
  month_change: number | null;
  forecast_points: Point[];
  start: string;
  end: string;
  granularity: string;
  details: Flow[];
  monthly: Flow[];
  categories: { category: string; amount: number }[];
  recent: Transaction[];
  budgets: Budget[];
  insights: Insight[];
  heatmap: Record<string, number>;
};
export type Classification = {
  winner: string;
  dataset_size: number;
  train_size: number;
  validation_size: number;
  test_size: number;
  trained_at: string;
  limitations: string;
  labels: string[];
  confusion: number[][];
  training_distribution: Record<string, number>;
  test_distribution: Record<string, number>;
  test_metrics: Scores;
  unseen_metrics: Scores & { count: number };
  comparison: (Scores & { name: string })[];
};
type Scores = {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
};
export type Performance = {
  classification: Classification;
  forecasting: Forecast;
  forecasting_weekly: Forecast;
  forecast_trained_at: string | null;
  feedback_count: number;
};
export const categories = [
  "Food and Dining",
  "Groceries",
  "Shopping",
  "Transportation",
  "Entertainment",
  "Healthcare",
  "Education",
  "Rent and Housing",
  "Electricity and Utilities",
  "Travel",
  "Subscriptions",
  "Insurance",
  "Investments",
  "Salary",
  "Other",
];
export const payments = [
  "UPI",
  "Cash",
  "Debit Card",
  "Credit Card",
  "Bank Transfer",
  "Digital Wallet",
];
export const currencies: Currency[] = ["INR", "USD", "EUR", "GBP"];

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function response(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const res = await fetch("/api" + path, {
    ...init,
    headers,
    credentials: "same-origin",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 && !init?.signal?.aborted && !path.startsWith("/auth/"))
      window.dispatchEvent(new Event("finwise-session-expired"));
    throw new ApiError(
      res.status,
      body.error?.message ?? "The request failed. Please try again.",
    );
  }
  return res;
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await response(path, init);
  return res.status === 204 ? (undefined as T) : res.json();
}
export function submit<T>(path: string, method: string, body?: unknown) {
  return api<T>(path, {
    method,
    body: body == null ? undefined : JSON.stringify(body),
  });
}
export async function download(path: string) {
  const res = await response(path);
  const file = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = file;
  link.download =
    res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ??
    "finwise-export";
  link.click();
  setTimeout(() => URL.revokeObjectURL(file), 1000);
}
export const money = (
  value: number | null | undefined,
  currency: Currency,
  digits = 0,
) =>
  value == null
    ? "—"
    : new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-GB", {
        style: "currency",
        currency,
        minimumFractionDigits: digits,
        maximumFractionDigits: 2,
      }).format(value);
export const readable = (
  day: string,
  options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
  },
) =>
  new Date(day.length === 10 ? day + "T12:00:00" : day).toLocaleDateString(
    "en-IN",
    options,
  );
let ledgerTimezone: string | undefined;
export function setLedgerTimezone(zone?: string) {
  ledgerTimezone = zone;
}
export const today = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ledgerTimezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const date = Object.fromEntries(parts.map(({type, value}) => [type, value]));
  return [date.year, date.month, date.day].join("-");
};
export function query(params: Record<string, string | number | undefined>) {
  return new URLSearchParams(
    Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== "")
      .map(([k, v]) => [k, String(v)]),
  ).toString();
}
export const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";
