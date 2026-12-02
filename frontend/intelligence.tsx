import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  Bell,
  Check,
  CircleHelp,
  FlaskConical,
  ScanLine,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ForecastChart } from "./charts";
import {
  message,
  money,
  query,
  readable,
  submit,
  type Forecast,
  type Insight,
  type Performance,
  type Predictions,
  type Transaction,
} from "./api";
import {
  CategoryIcon,
  Empty,
  ErrorState,
  InsightIcon,
  Loading,
  Panel,
  Select,
  Spinner,
  Title,
  useQuery,
  useWorkspace,
} from "./ui";

function ForecastPeriod({weekly, select}: {weekly: boolean; select: (weekly: boolean) => void}) {
  return <Select aria-label="Forecast evaluation period" value={weekly ? "weekly" : "monthly"}
    onChange={event => select(event.target.value === "weekly")}>
    <option value="monthly">Monthly</option>
    <option value="weekly">Weekly</option>
  </Select>;
}

function ForecastTile({
  title,
  fit,
  date,
}: {
  title: string;
  fit: Forecast;
  date: string | undefined;
}) {
  const { user } = useWorkspace();
  return (
    <Panel className="planning-card">
      <div className="planning-top">
        <span className="category-icon mint">
          <TrendingUp size={18} />
        </span>
        <h2>{title}</h2>
      </div>
      <div className="planning-amount">
        {money(fit.estimate, user.currency)}
      </div>
      {fit.estimate == null ? (
        <p className="helper-text">
          At least two full historical periods are needed to estimate spending.
        </p>
      ) : (
        <dl className="detail-list">
          <div>
            <dt>Period starts</dt>
            <dd>{date ? readable(date) : "—"}</dd>
          </div>
          <div>
            <dt>Approximate range</dt>
            <dd>
              {money(fit.lower, user.currency)}–
              {money(fit.upper, user.currency)}
            </dd>
          </div>
          <div>
            <dt>Method</dt>
            <dd>{fit.method}</dd>
          </div>
          <div>
            <dt>Complete periods used</dt>
            <dd>{fit.history}</dd>
          </div>
        </dl>
      )}
    </Panel>
  );
}
export function PredictionsPage() {
  const { user } = useWorkspace();
  const [weekly, setWeekly] = useState(false);
  const state = useQuery<Predictions>(
    "/predictions?" + query({ currency: user.currency }),
  );
  const data = state.data;
  return (
    <>
      <Title
        title="Expense predictions"
        sub="Estimate upcoming spending using your transaction history."
        actions={
          <Link className="btn secondary" to="/models">
            <FlaskConical size={17} /> Model performance
          </Link>
        }
      />
      {state.loading && <Loading />}
      {state.error && <ErrorState text={state.error} retry={state.refresh} />}
      {data && (
        <>
          <div className="planning-grid">
            <ForecastTile
              title="Next month"
              fit={data.monthly}
              date={data.next_month}
            />
            <ForecastTile
              title="Next week"
              fit={data.weekly}
              date={data.next_week}
            />
            <Panel className="planning-card">
              <div className="planning-top">
                <span className="category-icon lavender">
                  <Sparkles size={18} />
                </span>
                <h2>Expected monthly savings</h2>
              </div>
              <div className="planning-amount">
                {money(data.savings, user.currency)}
              </div>
              <p className="helper-text">
                Average income over recent complete months minus forecast
                expenses.
              </p>
              {data.trained_at && (
                <p className="helper-text">
                  Forecast generated {readable(data.trained_at)}.
                </p>
              )}
            </Panel>
          </div>
          <Panel
            title="Actual vs. predicted spending"
            sub="Two-period-ahead predictions on the chronological test window"
            action={<ForecastPeriod weekly={weekly} select={setWeekly} />}
          >
            <ForecastChart
              points={(weekly ? data.weekly : data.monthly).points}
              currency={user.currency}
              weekly={weekly}
            />
            <p className="helper-text">
              Forecast ranges are approximate. Unrecorded expenses, new habits,
              and one-off purchases can change the result.
            </p>
          </Panel>
          <div className="equal-grid">
            <Panel
              title="Next month by category"
              sub="Estimates are fitted by category and can differ from the total"
            >
              {data.categories.length ? (
                <div className="table-scroll">
                  <table className="ledger-table compact">
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Estimate</th>
                        <th>Range</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.categories.map((row) => (
                        <tr key={row.category}>
                          <td>{row.category}</td>
                          <td>{money(row.estimate, user.currency)}</td>
                          <td>
                            {money(row.lower, user.currency)}–
                            {money(row.upper, user.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty text="Category forecasts need historical expenses." />
              )}
            </Panel>
            <Panel
              title="Budget outlook"
              sub="Forecast compared with next month’s planned limits"
            >
              {data.budgets.length ? (
                <div className="insight-list">
                  {data.budgets.map((row) => (
                    <div className="insight-item" key={row.id}>
                      <InsightIcon
                        kind={
                          row.projected_overrun
                            ? "Budget warning"
                            : "Positive trend"
                        }
                      />
                      <div>
                        <strong>{row.category}</strong>
                        <p>
                          {row.predicted == null
                            ? "Insufficient forecast data"
                            : row.projected_overrun
                              ? "Potential overrun of " +
                                money(row.projected_overrun, user.currency)
                              : money(row.predicted, user.currency) +
                                " projected of " +
                                money(row.amount, user.currency)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty text="Create budgets for next month to see potential overruns.">
                  <Link className="btn secondary" to="/budgets">
                    Open budget planner
                  </Link>
                </Empty>
              )}
            </Panel>
          </div>
        </>
      )}
    </>
  );
}

type Flagged = Transaction & {
  score: number | null;
  reason: string;
  duplicate: boolean;
};
export function Notifications() {
  const { user, notify } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const unusual = params.get("view") === "unusual";
  const alerts = useQuery<Insight[]>(
    unusual ? null : "/notifications?" + query({ currency: user.currency }),
  );
  const anomalies = useQuery<Flagged[]>(
    unusual ? "/anomalies?" + query({ currency: user.currency }) : null,
  );
  const state = unusual ? anomalies : alerts;
  const [busy, setBusy] = useState<string>();
  async function run(key: string, url: string, success: string) {
    setBusy(key);
    try {
      await submit(url, "POST");
      state.refresh();
      notify(success);
    } catch (error) {
      notify(message(error), true);
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <>
      <Title
        title="Notifications"
        sub="Review spending changes, budget alerts and recurring payments."
      />
      <div className="segmented">
        <button
          aria-pressed={!unusual}
          className={!unusual ? "selected" : ""}
          onClick={() => setParams({})}
        >
          <Bell size={16} /> Financial insights
        </button>
        <button
          aria-pressed={unusual}
          className={unusual ? "selected" : ""}
          onClick={() => setParams({ view: "unusual" })}
        >
          <ScanLine size={16} /> Unusual expenses
        </button>
      </div>
      {state.loading && <Loading />}
      {state.error && <ErrorState text={state.error} retry={state.refresh} />}
      {!unusual && alerts.data && (
        <Panel
          title="Financial insights"
          sub="Generated from your ledger and plans. Estimates may change as your records grow."
        >
          {alerts.data.length ? (
            <div className="notice-list">
              {alerts.data.map((item) => (
                <article className="notice" key={item.key}>
                  <InsightIcon kind={item.kind} />
                  <div>
                    <div className="notice-label">
                      {item.kind}
                      {item.read && <span> · Read</span>}
                    </div>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                  </div>
                  {!item.read && (
                    <button
                      className="btn secondary small"
                      disabled={busy === item.key}
                      onClick={() =>
                        run(
                          item.key,
                          "/notifications/" +
                            item.key +
                            "/read?" +
                            query({ currency: user.currency }),
                          "Marked as read.",
                        )
                      }
                    >
                      <Check size={15} /> Mark as read
                    </button>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <Empty
              title="No insights yet"
              text="Insights appear when your transactions or budgets show meaningful patterns."
            />
          )}
        </Panel>
      )}
      {unusual && anomalies.data && (
        <Panel
          title="Unusual expenses"
          sub="These transactions have unusual patterns or possible matches. Review them against your own records."
        >
          {anomalies.data.length ? (
            <div className="notice-list">
              {anomalies.data.map((row) => (
                <article className="notice" key={row.id}>
                  <CategoryIcon category={row.category} />
                  <div>
                    <div className="notice-label">
                      {row.category} · {readable(row.day)}
                    </div>
                    <strong>
                      {row.title} · {money(row.amount, user.currency)}
                    </strong>
                    <p>
                      {row.reason}
                      {row.score != null
                        ? " · Isolation Forest score " + row.score
                        : ""}
                    </p>
                  </div>
                  <button
                    className="btn secondary small"
                    disabled={busy === String(row.id)}
                    onClick={() =>
                      run(
                        String(row.id),
                        "/anomalies/" + row.id + "/dismiss",
                        "Marked as normal.",
                      )
                    }
                  >
                    <Check size={15} /> Mark as normal
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <Empty
              title="No unusual expenses to review"
              text="Potentially unusual or duplicate expenses will appear here."
            />
          )}
        </Panel>
      )}
    </>
  );
}

const starterQuestions = [
  "How much did I spend this month?",
  "What is my highest spending category?",
  "What are my predicted expenses for next month?",
  "Am I exceeding my monthly budget?",
];
export function Assistant() {
  const { user } = useWorkspace();
  const [conversation, setConversation] = useState<
    { type: "question" | "answer"; text: string }[]
  >([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (conversation.length)
      bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [conversation, busy]);
  async function ask(text: string) {
    text = text.trim();
    if (!text || busy) return;
    setBusy(true);
    setQuestion("");
    setFailure("");
    setConversation((old) => [...old, { type: "question", text }]);
    try {
      const reply = await submit<{ answer: string }>("/assistant", "POST", {
        question: text,
        currency: user.currency,
      });
      setConversation((old) => [
        ...old,
        { type: "answer", text: reply.answer },
      ]);
    } catch (error) {
      setFailure(message(error));
      setQuestion(text);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Title
        title="AI finance assistant"
        sub="Ask about your spending, budgets, and goals."
      />
      <Panel className="assistant-panel">
        <div className="assistant-header">
          <div className="category-icon mint">
            <Sparkles size={21} />
          </div>
          <div>
            <h2>Ask FinWise</h2>
            <p>Powered by your {user.currency} ledger</p>
          </div>
          <span
            title="Runs locally using your account data"
            className="assistant-private"
          >
            <ShieldCheck size={16} /> Private
          </span>
        </div>
        <div className="conversation" aria-live="polite">
          {!conversation.length && (
            <div className="chat-welcome">
              <div className="chat-spark">
                <Sparkles size={28} />
              </div>
              <h2>What would you like to know?</h2>
              <p>
                Ask a question about your transactions or choose one to get
                started.
              </p>
              <div className="prompt-grid">
                {starterQuestions.map((prompt) => (
                  <button
                    key={prompt}
                    className="prompt"
                    onClick={() => ask(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
          {conversation.map((row, index) => (
            <div className={"chat-row " + row.type} key={index}>
              {row.type === "answer" && (
                <span className="category-icon mint">
                  <Sparkles size={16} />
                </span>
              )}
              <div className="bubble">{row.text}</div>
            </div>
          ))}
          {busy && (
            <div className="chat-row answer">
              <span className="category-icon mint">
                <Sparkles size={16} />
              </span>
              <div className="bubble">
                <Spinner /> Checking your records…
              </div>
            </div>
          )}
          <div ref={bottom} />
        </div>
        <form
          className="chat-form"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(question);
          }}
        >
          {failure && <ErrorState text={failure} />}
          <div className="chat-input">
            <input
              aria-label="Ask a financial question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask a financial question…"
              maxLength={400}
            />
            <button
              className="btn primary"
              aria-label="Send question"
              disabled={busy || !question.trim()}
            >
              <Send size={17} />
            </button>
          </div>
          <p>
            Answers are informational and based on your recorded transactions.
          </p>
        </form>
      </Panel>
    </>
  );
}

const percent = (value: number) => (value * 100).toFixed(1) + "%";
export function Models() {
  const { user, notify } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const state = useQuery<Performance>(
    "/ml/performance?" + query({ currency: user.currency }),
  );
  const classification = state.data?.classification;
  const [weekly, setWeekly] = useState(false);
  const forecast = weekly ? state.data?.forecasting_weekly : state.data?.forecasting;
  return (
    <>
      <Title
        title="ML model performance"
        sub="Inspect training data, validation results and forecast accuracy."
        actions={
          user.can_retrain && (
            <button
              className="btn primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await submit("/ml/retrain", "POST");
                  state.refresh();
                  notify("Classification model retrained.");
                } catch (error) {
                  notify(message(error), true);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? <Spinner /> : <Activity size={16} />} Retrain classifier
            </button>
          )
        }
      />
      {state.loading && <Loading />}
      {state.error && <ErrorState text={state.error} retry={state.refresh} />}
      {classification && forecast && (
        <>
          <Panel
            title="Transaction classification"
            sub={
              classification.winner +
              " · TF-IDF · trained " +
              readable(classification.trained_at)
            }
          >
            <div className="stat-strip">
              <div>
                <span>Synthetic dataset</span>
                <strong>{classification.dataset_size} rows</strong>
              </div>
              <div>
                <span>Training / validation / test</span>
                <strong>
                  {classification.train_size} / {classification.validation_size}{" "}
                  / {classification.test_size}
                </strong>
              </div>
              <div>
                <span>Held-out accuracy</span>
                <strong>{percent(classification.test_metrics.accuracy)}</strong>
              </div>
              <div>
                <span>Held-out macro F1</span>
                <strong>{percent(classification.test_metrics.f1)}</strong>
              </div>
            </div>
            <p className="helper-text">
              Unseen-merchant benchmark ({classification.unseen_metrics.count}{" "}
              synthetic examples):{" "}
              {percent(classification.unseen_metrics.accuracy)} accuracy and{" "}
              {percent(classification.unseen_metrics.f1)} macro F1.
            </p>
            <p className="helper-text">
              {classification.limitations} Your account has{" "}
              {state.data?.feedback_count} recorded category corrections.
              Personal corrections stay in your account.
            </p>
          </Panel>
          <div className="equal-grid">
            <Panel
              title="Classifier comparison"
              sub="Validation scores, macro-averaged across categories"
            >
              <div className="chart-canvas">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={classification.comparison.map((row) => ({
                      ...row,
                      label: row.name.replace("Multinomial ", ""),
                    }))}
                  >
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "var(--muted)" }}
                    />
                    <YAxis
                      domain={[0, 1]}
                      tickFormatter={(value) => Math.round(value * 100) + "%"}
                      tick={{ fontSize: 11, fill: "var(--muted)" }}
                    />
                    <Tooltip
                      formatter={(value: number) => percent(value)}
                      contentStyle={{ background: "var(--card)" }}
                    />
                    <Legend />
                    <Bar name="Accuracy" dataKey="accuracy" fill="#19a98e" />
                    <Bar name="Precision" dataKey="precision" fill="#7e92e8" />
                    <Bar name="Recall" dataKey="recall" fill="#f0ad5b" />
                    <Bar name="F1" dataKey="f1" fill="#9b77e0" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel
              title="Classification scores"
              sub="Validation comparison and final test set"
            >
              <div className="table-scroll">
                <table className="ledger-table compact">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>Accuracy</th>
                      <th>Precision</th>
                      <th>Recall</th>
                      <th>F1</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...classification.comparison,
                      {
                        name: "Selected model (test)",
                        ...classification.test_metrics,
                      },
                    ].map((row) => (
                      <tr key={row.name}>
                        <td>{row.name}</td>
                        <td>{percent(row.accuracy)}</td>
                        <td>{percent(row.precision)}</td>
                        <td>{percent(row.recall)}</td>
                        <td>{percent(row.f1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
          <Panel
            title="Confusion matrix"
            sub="Rows are actual categories. Columns are predicted categories. Counts reflect the held-out test split."
          >
            <div className="table-scroll">
              <table className="matrix">
                <thead>
                  <tr>
                    <th>Actual category</th>
                    <th>Train / Test</th>
                    {classification.labels.map((label, index) => (
                      <th key={label} title={label}>
                        {index + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {classification.labels.map((label, index) => (
                    <tr key={label}>
                      <th>
                        {index + 1}. {label}
                      </th>
                      <td>
                        {classification.training_distribution[label]} /{" "}
                        {classification.test_distribution[label]}
                      </td>
                      {classification.confusion[index].map((count, column) => (
                        <td
                          key={column}
                          title={
                            label +
                            " predicted as " +
                            classification.labels[column]
                          }
                          className={
                            count ? (index === column ? "match" : "miss") : ""
                          }
                        >
                          {count}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel
            title="Forecast evaluation"
            action={<ForecastPeriod weekly={weekly} select={setWeekly} />}
            sub={
              forecast.method +
              (state.data?.forecast_trained_at
                ? " · generated " + readable(state.data.forecast_trained_at)
                : "")
            }
          >
            <ForecastChart points={forecast.points} currency={user.currency} weekly={weekly} />
            {forecast.comparison.length > 0 && (
              <>
                <p className="helper-text">
                  {forecast.train_size} training, {forecast.validation_size}{" "}
                  validation, and {forecast.test_size} test observations in
                  chronological order. Both evaluation windows forecast two periods ahead. Model selection uses validation MAE.
                  The chart shows the selected model on the later test split.
                </p>
                <div className="table-scroll">
                  <table className="ledger-table compact">
                    <thead>
                      <tr>
                        <th>Method</th>
                        <th>MAE</th>
                        <th>RMSE</th>
                        <th>R²</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        ...forecast.comparison,
                        ...(forecast.test_metrics
                          ? [
                              {
                                name: "Selected model (test)",
                                ...forecast.test_metrics,
                              },
                            ]
                          : []),
                      ].map((row) => (
                        <tr key={row.name}>
                          <td>{row.name}</td>
                          <td>{money(row.mae, user.currency)}</td>
                          <td>{money(row.rmse, user.currency)}</td>
                          <td>{row.r2 ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {forecast.importance?.length ? (
              <dl className="detail-list">
                {forecast.importance.map((row) => (
                  <div key={row.name}>
                    <dt>{row.name}</dt>
                    <dd>{percent(row.weight)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </Panel>
        </>
      )}
    </>
  );
}
