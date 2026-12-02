import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Download,
  FileUp,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  api,
  categories,
  download,
  message,
  money,
  payments,
  query,
  submit,
  today,
  type Transaction,
} from "./api";
import { TransactionTable } from "./dashboard";
import {
  Confirm,
  Empty,
  ErrorState,
  Field,
  Loading,
  Modal,
  Panel,
  Select,
  Spinner,
  Title,
  useQuery,
  useWorkspace,
} from "./ui";

type Suggestion = { category: string; confidence: number; reliable: boolean };
function TransactionForm({
  existing,
  saved,
  cancel,
}: {
  existing?: Transaction;
  saved: () => void;
  cancel: () => void;
}) {
  const { user, notify } = useWorkspace();
  const [title, setTitle] = useState(existing?.title ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [kind, setKind] = useState<"income" | "expense">(
    existing?.kind ?? "expense",
  );
  const [category, setCategory] = useState(existing?.category ?? "");
  const [categoryEdited, setCategoryEdited] = useState(!!existing?.category);
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [suggestionState, setSuggestionState] = useState<"idle" | "loading" | "unavailable">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const text = (title + " " + description).trim();
    if (text.length < 3) {
      setSuggestion(undefined);
      setSuggestionState("idle");
      return;
    }
    const controller = new AbortController();
    setSuggestionState("loading");
    const timer = setTimeout(() => {
      api<Suggestion>("/ml/categorize", {
        method: "POST",
        body: JSON.stringify({ text }),
        signal: controller.signal,
      })
        .then((result) => {
          if (!controller.signal.aborted) {
            setSuggestion(result);
            setSuggestionState("idle");
            if (!categoryEdited)
              setCategory(result?.reliable ? result.category : "");
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setSuggestionState("unavailable");
        });
    }, 460);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [title, description, categoryEdited]);
  useEffect(() => {
    if (!categoryEdited) setCategory("");
  }, [title, description, categoryEdited]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const body = {
      ...Object.fromEntries(form),
      title,
      description,
      kind,
      category: category || null,
      recurring: form.has("recurring"),
      currency: existing?.currency ?? user.currency,
    };
    try {
      await submit(
        existing ? "/transactions/" + existing.id : "/transactions",
        existing ? "PATCH" : "POST",
        body,
      );
      notify(existing ? "Transaction updated." : "Transaction added.");
      saved();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="stack-form">
      <div className="segmented field-segment" aria-label="Transaction type">
        {(["expense", "income"] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={value === kind ? "selected" : ""}
            aria-pressed={value === kind}
            onClick={() => setKind(value)}
          >
            {value === "expense" ? "Expense" : "Income"}
          </button>
        ))}
      </div>
      <Field label="Transaction title">
        <input
          placeholder="e.g. Swiggy dinner order"
          required
          maxLength={140}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setSuggestion(undefined);
          }}
        />
      </Field>
      <div className="form-grid">
        <Field label={"Amount (" + (existing?.currency ?? user.currency) + ")"}>
          <input
            name="amount"
            type="number"
            min=".01"
            max="10000000"
            step=".01"
            placeholder="0.00"
            defaultValue={existing?.amount}
            required
          />
        </Field>
        <Field label="Date">
          <input
            name="day"
            type="date"
            defaultValue={existing?.day ?? today()}
            required
          />
        </Field>
        <Field label="Category">
          <Select
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setCategoryEdited(true);
            }}
            required
          >
            <option value="">Choose a category</option>
            {categories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </Select>
        </Field>
        <Field label="Payment method">
          <Select name="payment" defaultValue={existing?.payment ?? "UPI"}>
            {payments.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </Select>
        </Field>
      </div>
      {suggestionState === "loading" && <p className="helper-text" role="status">Checking category…</p>}
      {suggestionState === "unavailable" && <p className="helper-text" role="status">Category suggestions are unavailable. Choose a category manually.</p>}
      {suggestion && (
        <div className="suggestion">
          <Sparkles size={16} />
          <span>
            {suggestion.reliable ? "Suggested" : "Please confirm"} ·{" "}
            {suggestion.category} ({Math.round(suggestion.confidence * 100)}%
            confidence)
          </span>
          {category !== suggestion.category && (
            <button
              className="text-link"
              type="button"
              onClick={() => {
                setCategory(suggestion.category);
                setCategoryEdited(true);
              }}
            >
              Use category
            </button>
          )}
        </div>
      )}
      <Field label="Description">
        <input
          value={description}
          maxLength={1000}
          onChange={(event) => {
            setDescription(event.target.value);
            setSuggestion(undefined);
          }}
          placeholder="Merchant or description from your statement"
        />
      </Field>
      <Field label="Notes">
        <textarea
          name="notes"
          rows={3}
          maxLength={2000}
          defaultValue={existing?.notes}
          placeholder="Optional context for this transaction"
        />
      </Field>
      <label className="check">
        <input
          name="recurring"
          type="checkbox"
          defaultChecked={existing?.recurring}
        />{" "}
        {existing?.recurring ? "Keep monthly schedule active" : "Repeat monthly"}
      </label>
      {existing?.recurring && <p className="helper-text">Changes apply to this occurrence. Clear the checkbox to stop future repeats.</p>}
      {error && <ErrorState text={error} />}
      <div className="form-actions">
        <button type="button" className="btn secondary" onClick={cancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy}>
          {busy && <Spinner />}
          {existing ? "Save changes" : "Save transaction"}
        </button>
      </div>
    </form>
  );
}

export function AddTransaction() {
  const navigate = useNavigate();
  return (
    <>
      <Title
        title="Add transaction"
        sub="Record an income or expense in your ledger."
        actions={
          <Link to="/transactions" className="btn secondary">
            Transactions
          </Link>
        }
      />
      <Panel
        title="Transaction details"
        sub="Describe the purchase or payment to get a category suggestion."
        className="form-panel"
      >
        <TransactionForm
          saved={() => navigate("/transactions")}
          cancel={() => navigate("/transactions")}
        />
      </Panel>
    </>
  );
}

type PreviewRow = {
  line: number;
  status: "valid" | "duplicate" | "error";
  error?: string;
  data?: Transaction;
};
function ImportDialog({
  close,
  saved,
}: {
  close: () => void;
  saved: () => void;
}) {
  const { user, notify } = useWorkspace();
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [content, setContent] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [duplicates, setDuplicates] = useState(false);
  const valid = rows.filter((row) => row.status === "valid").length;
  const possible = rows.filter((row) => row.status === "duplicate").length;
  const invalid = rows.length - valid - possible;
  return (
    <Modal
      wide
      title="Import transactions"
      description="Preview a bank CSV and review errors or potential duplicates before adding rows."
      close={close}
    >
      <div className="stack-form">
        <Field label="CSV file">
          <input
            accept=".csv,text/csv"
            type="file"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              setRows([]);
              setError("");
              setContent("");
              setName(file?.name ?? "");
              setDuplicates(false);
              if (!file) return;
              if (
                !file.name.toLowerCase().endsWith(".csv") ||
                file.size > 500000
              ) {
                setError("Choose a .csv file under 500 KB.");
                return;
              }
              setBusy(true);
              try {
                const bytes = await file.arrayBuffer();
                let content: string;
                try {
                  content = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
                } catch {
                  throw new Error("Save the CSV as UTF-8 and try again.");
                }
                const result = await submit<{ rows: PreviewRow[] }>(
                  "/transactions/import/preview",
                  "POST",
                  { content, currency: user.currency },
                );
                setContent(content);
                setRows(result.rows);
                if (!result.rows.length)
                  setError("This CSV contains no transaction rows.");
              } catch (error) {
                setError(message(error));
              } finally {
                setBusy(false);
              }
            }}
          />
        </Field>
        <p className="helper-text">
          Required columns are <code>title</code>, <code>amount</code>,{" "}
          <code>kind</code> (income or expense), and <code>day</code>{" "}
          (YYYY-MM-DD).{" "}
          <button type="button" className="text-link" onClick={() =>
            download("/transactions/template?" + query({currency: user.currency})).catch(error => setError(message(error)))
          }>Download a template</button>
          .
        </p>
        {rows.length > 0 && (
          <>
            <strong>
              {name} · {valid} valid · {possible} possible duplicates ·{" "}
              {invalid} invalid
            </strong>
            <div className="table-scroll preview-table">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Status</th>
                    <th>Transaction or validation error</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.line}>
                      <td>{row.line}</td>
                      <td>
                        <span className={"tag " + row.status}>
                          {row.status}
                        </span>
                      </td>
                      <td>
                        {row.data
                          ? row.data.title +
                            " · " +
                            row.data.day +
                            " · " +
                            money(row.data.amount, row.data.currency)
                          : row.error}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {possible > 0 && (
          <label className="check">
            <input
              type="checkbox"
              checked={duplicates}
              onChange={(event) => setDuplicates(event.target.checked)}
            />{" "}
            Include possible duplicates
          </label>
        )}
        {error && <ErrorState text={error} />}
        <div className="form-actions">
          <button className="btn secondary" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={busy || valid + (duplicates ? possible : 0) === 0}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const result = await submit<{ saved: number; skipped: number }>(
                  "/transactions/import",
                  "POST",
                  {
                    content,
                    currency: user.currency,
                    allow_duplicates: duplicates,
                  },
                );
                notify(
                  result.saved + " imported · " + result.skipped + " skipped",
                );
                saved();
                close();
              } catch (error) {
                setError(message(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy && <Spinner />} Import transactions
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function Transactions() {
  const { user, notify } = useWorkspace();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [category, setCategory] = useState("");
  const [payment, setPayment] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Transaction>();
  const [deleting, setDeleting] = useState<Transaction>();
  const [stopRecurring, setStopRecurring] = useState(false);
  const [importing, setImporting] = useState(false);
  const state = useQuery<{
    items: Transaction[];
    total: number;
    page_size: number;
  }>(
    "/transactions?" +
      query({
        currency: user.currency,
        page,
        search,
        kind,
        category,
        payment,
        start,
        end,
      }),
  );
  const reset =
    (setter: (value: string) => void) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setter(event.target.value);
      setPage(1);
    };
  const pages = Math.max(
    1,
    Math.ceil((state.data?.total ?? 0) / (state.data?.page_size ?? 20)),
  );
  return (
    <>
      <Title
        title="Transactions"
        sub="Search, organize and manage your financial activity."
        actions={
          <>
            <button
              className="btn secondary"
              onClick={() => setImporting(true)}
            >
              <FileUp size={16} /> Import CSV
            </button>
            <button
              className="btn secondary"
              onClick={() =>
                download(
                  "/transactions/export?" + query({ currency: user.currency }),
                ).catch((error) => notify(message(error), true))
              }
            >
              <Download size={16} /> Export CSV
            </button>
            <Link to="/transactions/new" className="btn primary">
              <Plus size={17} /> Add transaction
            </Link>
          </>
        }
      />
      <Panel
        title="Transaction ledger"
        sub={
          state.data
            ? state.data.total + " matching transactions"
            : "Income and expenses"
        }
      >
        <div className="ledger-filters">
          <div className="search-field">
            <Search size={17} />
            <input
              aria-label="Search transactions"
              placeholder="Search transactions"
              value={search}
              onChange={reset(setSearch)}
            />
          </div>
          <Select
            aria-label="Transaction type"
            value={kind}
            onChange={reset(setKind)}
          >
            <option value="">All types</option>
            <option value="income">Income</option>
            <option value="expense">Expense</option>
          </Select>
          <Select
            aria-label="Transaction category"
            value={category}
            onChange={reset(setCategory)}
          >
            <option value="">All categories</option>
            {categories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </Select>
          <Select
            aria-label="Payment method"
            value={payment}
            onChange={reset(setPayment)}
          >
            <option value="">All payments</option>
            {payments.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </Select>
        </div>
        <div className="inline-fields transaction-dates">
          <Field label="From">
            <input type="date" value={start} onChange={reset(setStart)} />
          </Field>
          <Field label="To">
            <input
              type="date"
              min={start}
              value={end}
              onChange={reset(setEnd)}
            />
          </Field>
          {(search || category || kind || payment || start || end) && (
            <button
              className="btn ghost"
              onClick={() => {
                setSearch("");
                setCategory("");
                setKind("");
                setPayment("");
                setStart("");
                setEnd("");
                setPage(1);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        {state.loading && <Loading />}
        {state.error && <ErrorState text={state.error} retry={state.refresh} />}
        {state.data &&
          (state.data.items.length ? (
            <TransactionTable
              items={state.data.items}
              actions={(row) => (
                <div className="row-actions">
                  <button
                    className="icon-btn"
                    aria-label={"Edit " + row.title}
                    onClick={() => setEditing(row)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={"Delete " + row.title}
                    onClick={() => {
                      setDeleting(row);
                      setStopRecurring(false);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            />
          ) : (
            <Empty
              title="No matching transactions"
              text="Adjust your filters or add a transaction to get started."
            />
          ))}
        {state.data && pages > 1 && (
          <div className="pagination">
            <button
              className="btn secondary small"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              className="btn secondary small"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </Panel>
      {editing && (
        <Modal
          title="Edit transaction"
          description="Update a recorded transaction."
          close={() => setEditing(undefined)}
        >
          <TransactionForm
            existing={editing}
            cancel={() => setEditing(undefined)}
            saved={() => {
              setEditing(undefined);
              state.refresh();
            }}
          />
        </Modal>
      )}
      {deleting && (
        <Confirm
          title="Delete transaction?"
          description={deleting.title + " will be removed from your ledger."}
          close={() => setDeleting(undefined)}
          action={async () => {
            await submit(
              "/transactions/" +
                deleting.id +
                "?stop_recurring=" +
                stopRecurring,
              "DELETE",
            );
            if (state.data?.items.length === 1 && page > 1) setPage(page - 1);
            state.refresh();
            notify("Transaction deleted.");
          }}
        >
          {deleting.recurring && (
            <label className="check">
              <input
                type="checkbox"
                checked={stopRecurring}
                onChange={(event) => setStopRecurring(event.target.checked)}
              />{" "}
              Also stop future repeats
            </label>
          )}
        </Confirm>
      )}
      {importing && (
        <ImportDialog
          close={() => setImporting(false)}
          saved={() => {
            setPage(1);
            state.refresh();
          }}
        />
      )}
    </>
  );
}
