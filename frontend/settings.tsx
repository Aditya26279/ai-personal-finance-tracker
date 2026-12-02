import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Download, FileText, ShieldCheck, Trash2 } from "lucide-react";
import {
  currencies,
  download,
  message,
  query,
  submit,
  today,
  type Profile,
} from "./api";
import {
  Confirm,
  ErrorState,
  Field,
  Panel,
  Select,
  Spinner,
  Title,
  useWorkspace,
} from "./ui";

const reports = [
  [
    "monthly",
    "Monthly summary",
    "Cash flow, categories, insights and transactions for the selected period.",
  ],
  [
    "annual",
    "Annual summary",
    "Review year-to-date cash flow and spending or choose a custom period.",
  ],
  [
    "categories",
    "Category expenses",
    "Compare how much you spent in each category.",
  ],
  [
    "cash-flow",
    "Income and expenses",
    "See incoming and outgoing cash by reporting period.",
  ],
  [
    "budgets",
    "Budget performance",
    "Compare limits with recorded expenses and remaining amounts.",
  ],
  [
    "goals",
    "Savings goals",
    "Track goal progress, contribution targets and estimated dates.",
  ],
  [
    "forecast",
    "Expense forecasting",
    "Export spending estimates, ranges and historical model comparisons.",
  ],
];
export function Reports() {
  const { user, notify } = useWorkspace();
  const [period, setPeriod] = useState("default");
  const [start, setStart] = useState(today().slice(0, 7) + "-01");
  const [end, setEnd] = useState(today());
  const [busy, setBusy] = useState("");
  async function exportReport(kind: string, format: string) {
    const token = kind + format;
    setBusy(token);
    try {
      await download(
        "/reports/" +
          kind +
          "?" +
          query({
            format,
            currency: user.currency,
            ...(period === "custom" ? { start, end } : {}),
          }),
      );
      notify("Report downloaded.");
    } catch (error) {
      notify(message(error), true);
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <Title
        title="Financial reports"
        sub="Download your financial summaries as PDF or CSV."
      />
      <Panel
        title="Report period"
        sub="By default, annual reports use the current year and other reports use the current month."
      >
        <div className="inline-fields">
          <Field label="Date range">
            <Select
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
            >
              <option value="default">Default period</option>
              <option value="custom">Custom dates</option>
            </Select>
          </Field>
          {period === "custom" && (
            <>
              <Field label="Start date">
                <input
                  type="date"
                  value={start}
                  onChange={(event) => setStart(event.target.value)}
                />
              </Field>
              <Field label="End date">
                <input
                  type="date"
                  min={start}
                  value={end}
                  onChange={(event) => setEnd(event.target.value)}
                />
              </Field>
            </>
          )}
        </div>
      </Panel>
      <div className="planning-grid">
        {reports.map(([key, title, description]) => (
          <Panel key={key} className="planning-card">
            <div className="planning-top">
              <span className="category-icon blue">
                <FileText size={18} />
              </span>
              <h2>{title}</h2>
            </div>
            <p className="helper-text report-copy">{description}</p>
            <div className="report-actions">
              {["pdf", "csv"].map((format) => (
                <button
                  className={
                    "btn " + (format === "pdf" ? "primary" : "secondary")
                  }
                  key={format}
                  aria-label={"Download " + title + " " + format.toUpperCase()}
                  disabled={
                    !!busy ||
                    (period === "custom" && (!start || !end || end < start))
                  }
                  onClick={() => exportReport(key, format)}
                >
                  {busy === key + format ? <Spinner /> : <Download size={16} />}{" "}
                  {format.toUpperCase()}
                </button>
              ))}
            </div>
          </Panel>
        ))}
      </div>
    </>
  );
}

export function Settings() {
  const { user, setUser, notify } = useWorkspace();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [remove, setRemove] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      setUser(
        await submit<Profile>(
          "/profile",
          "PATCH",
          Object.fromEntries(new FormData(event.currentTarget)),
        ),
      );
      notify("Settings saved.");
    } catch (error) {
      setError(message(error));
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <Title
        title="Profile and settings"
        sub="Manage your account, appearance and financial data."
      />
      <Panel
        title="Profile"
        sub="Update your display name and ledger preferences."
        className="form-panel"
      >
        <form className="stack-form" onSubmit={save}>
          <div className="form-grid">
            <Field label="Display name">
              <input
                name="name"
                required
                maxLength={80}
                defaultValue={user.name}
              />
            </Field>
            <Field label="Email address">
              <input
                readOnly
                value={user.demo ? "Synthetic demo session" : user.email}
              />
            </Field>
            <Field label="Ledger currency">
              <Select name="currency" defaultValue={user.currency}>
                {currencies.map((currency) => (
                  <option key={currency}>{currency}</option>
                ))}
              </Select>
            </Field>
            <Field label="Theme">
              <Select name="theme" defaultValue={user.theme}>
                <option value="system">System default</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </Select>
            </Field>
          </div>
          <p className="helper-text">
            Currencies use separate ledgers. Changing your preference switches
            which ledger you see.
          </p>
          {error && <ErrorState text={error} />}
          <div className="form-actions">
            <button className="btn primary" disabled={saving}>
              {saving && <Spinner />} Save settings
            </button>
          </div>
        </form>
      </Panel>
      <Panel
        title="Account data"
        sub="Download a copy of your records or remove your account."
        className="form-panel"
      >
        <div className="settings-action">
          <span className="category-icon mint">
            <ShieldCheck size={18} />
          </span>
          <div>
            <strong>Export account data</strong>
            <p>
              Download transactions, savings goals, budgets, and profile
              settings as JSON.
            </p>
          </div>
          <button
            className="btn secondary"
            onClick={() =>
              download("/profile/export").catch((error) =>
                notify(message(error), true),
              )
            }
          >
            <Download size={16} /> Export
          </button>
        </div>
        <div className="settings-action">
          <span className="category-icon rose">
            <Trash2 size={18} />
          </span>
          <div>
            <strong>Delete account</strong>
            <p>Permanently remove your account and its financial records.</p>
          </div>
          <button
            className="btn danger"
            onClick={() => {
              setRemove(true);
              setPassword("");
            }}
          >
            Delete account
          </button>
        </div>
      </Panel>
      {remove && (
        <Confirm
          title="Permanently delete this account?"
          description="This will remove all transactions, budgets, goals, and other stored records for this account."
          close={() => setRemove(false)}
          action={async () => {
            await submit("/profile", "DELETE", { password });
            setUser(null);
            navigate("/", { replace: true });
            notify("Account deleted.");
          }}
        >
          {!user.demo && (
            <Field label="Current password">
              <input
                type="password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
              />
            </Field>
          )}
        </Confirm>
      )}
    </>
  );
}
