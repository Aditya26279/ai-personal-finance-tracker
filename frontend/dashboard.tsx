import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  CircleDollarSign,
  PiggyBank,
  Plus,
  ScanLine,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Breakdown, CashFlow, FlowLegend, ForecastChart } from "./charts";
import {
  money,
  query,
  readable,
  today,
  type Dashboard as Data,
  type Transaction,
} from "./api";
import {
  CategoryIcon,
  Empty,
  ErrorState,
  Field,
  InsightIcon,
  Loading,
  Panel,
  Progress,
  Select,
  Title,
  useQuery,
  useWorkspace,
} from "./ui";

export function TransactionTable({
  items,
  actions,
}: {
  items: Transaction[];
  actions?: (row: Transaction) => React.ReactNode;
}) {
  const { user } = useWorkspace();
  return (
    <div className="table-scroll">
      <table className="ledger-table">
        <thead>
          <tr>
            <th>Transaction</th>
            <th>Category</th>
            <th>Date</th>
            <th>Amount</th>
            {actions && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {items.map((row) => (
            <tr key={row.id}>
              <td>
                <div className="merchant">
                  <CategoryIcon category={row.category} />
                  <div>
                    <strong>{row.title}</strong>
                    <span>
                      {row.payment}
                      {row.recurring ? " · Monthly" : row.day > today() ? " · Planned" : ""}
                    </span>
                  </div>
                </div>
              </td>
              <td>
                <span className="tag">{row.category}</span>
              </td>
              <td className="table-date">
                {readable(row.day, {
                  month: "short",
                  day: "numeric",
                  year:
                    new Date().getFullYear() !== Number(row.day.slice(0, 4))
                      ? "numeric"
                      : undefined,
                })}
              </td>
              <td className={row.kind === "income" ? "positive num" : "num"}>
                {row.kind === "income" ? "+" : "−"}
                {money(row.amount, row.currency ?? user.currency)}
              </td>
              {actions && <td className="table-actions">{actions(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Heatmap({ data, start, end }: { data: Record<string, number>; start: string; end: string }) {
  const { user } = useWorkspace();
  const current = today();
  const last = new Date((end < current ? end : current) + "T12:00:00");
  const earliest = new Date(start + "T12:00:00");
  const first = new Date(Math.max(new Date(last.getFullYear(), last.getMonth() - 2, 1, 12).getTime(), earliest.getTime()));
  first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const points: { date: string; value: number }[] = [];
  for (const date = first; date <= last; date.setDate(date.getDate() + 1)) {
    const iso = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    points.push({ date: iso, value: data[iso] ?? 0 });
  }
  const [active, setActive] = useState<{ date: string; value: number }>();
  const maximum = Math.max(1, ...points.map(point => point.value));
  if (earliest > last) return <Empty text="This range has no elapsed days to display." />;
  return (
    <>
      <div className="heat-shell">
        <div className="heat-labels">
          <span>Mon</span>
          <span>Wed</span>
          <span>Fri</span>
        </div>
        <div className="heat-grid">
          {points.map((point) => point.date < start ? <span key={point.date} aria-hidden="true" /> : (
            <button
              key={point.date}
              type="button"
              aria-label={
                readable(point.date) + " " + money(point.value, user.currency)
              }
              onFocus={() => setActive(point)}
              onMouseEnter={() => setActive(point)}
              onClick={() => setActive(point)}
              className={
                "heat level-" +
                (point.value
                  ? Math.max(1, Math.ceil(Math.sqrt(point.value / maximum) * 4))
                  : 0)
              }
            />
          ))}
        </div>
      </div>
      <div className="heat-foot">
        <span>
          {active
            ? readable(active.date) + " · " + money(active.value, user.currency)
            : "Select a day to see its spending"}
        </span>
        <span>
          Less <i className="level-0" />
          <i className="level-1" />
          <i className="level-2" />
          <i className="level-3" />
          <i className="level-4" /> More
        </span>
      </div>
    </>
  );
}
const periods = [
  ["six-months", "Last 6 months"],
  ["daily", "Today"],
  ["weekly", "This week"],
  ["monthly", "This month"],
  ["yearly", "This year"],
  ["custom", "Custom range"],
];
export function Overview({ analytics = false }: { analytics?: boolean }) {
  const { user } = useWorkspace();
  const [period, setPeriod] = useState("six-months");
  const [start, setStart] = useState(today().slice(0, 7) + "-01");
  const [end, setEnd] = useState(today());
  const dateParams = period === "custom" ? { start, end } : {};
  const state = useQuery<Data>(
    "/dashboard?" + query({ currency: user.currency, period, ...dateParams }),
  );
  const data = state.data;
  const currency = user.currency;
  const firstName = user.name.trim().split(/\s+/)[0];
  const tools = (
    <>
      <div className="date-select">
        <CalendarDays size={16} />
        <Select
          aria-label="Date range"
          value={period}
          onChange={(event) => setPeriod(event.target.value)}
        >
          {periods.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <Link className="btn primary" to="/transactions/new">
        <Plus size={18} /> Add transaction
      </Link>
    </>
  );
  return (
    <>
      <Title
        title={analytics ? "Expense analytics" : "Financial overview"}
        sub={
          analytics
            ? "Explore your cash flow and spending patterns."
            : "Welcome back, " +
              firstName +
              ". Here’s how your finances are doing."
        }
        actions={tools}
      />
      {period === "custom" && (
        <div className="inline-fields date-custom">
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
              value={end}
              min={start}
              onChange={(event) => setEnd(event.target.value)}
            />
          </Field>
        </div>
      )}
      {state.error && <ErrorState text={state.error} retry={state.refresh} />}
      {state.loading && <Loading />}
      {data && (
        <>
          {!analytics && (
            <div className="metric-grid">
              <article className="metric balance">
                <div className="metric-top">
                  <span>Total balance</span>
                  <span className="metric-icon">
                    <Wallet size={18} />
                  </span>
                </div>
                <strong>{money(data.balance, currency)}</strong>
                <div className="metric-foot">All recorded transactions</div>
                <div className="balance-rings" aria-hidden="true" />
              </article>
              <article className="metric">
                <div className="metric-top">
                  <span>Total income</span>
                  <span className="metric-icon mint">
                    <ArrowDownLeft size={19} />
                  </span>
                </div>
                <strong>{money(data.income, currency)}</strong>
                <div className="metric-foot">In the selected period</div>
              </article>
              <article className="metric">
                <div className="metric-top">
                  <span>Total expenses</span>
                  <span className="metric-icon rose">
                    <ArrowUpRight size={19} />
                  </span>
                </div>
                <strong>{money(data.expense, currency)}</strong>
                <div className="metric-foot">
                  {data.month_change !== null ? (
                    <>
                      <span
                        className={
                          data.month_change > 0 ? "delta red" : "delta green"
                        }
                      >
                        {data.month_change > 0 ? (
                          <TrendingUp size={13} />
                        ) : (
                          <TrendingDown size={13} />
                        )}{" "}
                        {Math.abs(data.month_change)}%
                      </span>
                      <span> vs. last month to date</span>
                    </>
                  ) : (
                    "In the selected period"
                  )}
                </div>
              </article>
              <article className="metric">
                <div className="metric-top">
                  <span>Net savings</span>
                  <span className="metric-icon lavender">
                    <PiggyBank size={19} />
                  </span>
                </div>
                <strong>{money(data.savings, currency)}</strong>
                <div className="metric-foot">
                  {data.savings_rate !== null ? (
                    <>
                      <span className="delta green">{data.savings_rate}%</span>
                      <span> savings rate this month</span>
                    </>
                  ) : (
                    "Income less expenses"
                  )}
                </div>
              </article>
            </div>
          )}
          <div className="overview-grid">
            <Panel
              title="Cash flow"
              sub="Income and expenses over time"
              action={<FlowLegend />}
              className="cash-panel"
            >
              <CashFlow
                points={data.details}
                currency={currency}
                granularity={data.granularity}
              />
            </Panel>
            <Panel
              title="Spending breakdown"
              sub="Expenses by category"
              className="spend-panel"
            >
              <Breakdown data={data.categories} currency={currency} />
            </Panel>
          </div>
          {!analytics && (
            <>
              <div className="dashboard-band">
                <Link className="quick-card forecast-card" to="/predictions">
                  <span className="quick-icon">
                    <Sparkles size={20} />
                  </span>
                  <div>
                    <span>Next month’s forecast</span>
                    <strong>
                      {data.forecast == null
                        ? "Gathering history"
                        : money(data.forecast, currency)}
                    </strong>
                  </div>
                </Link>
                <Link className="quick-card" to="/budgets">
                  <span className="quick-icon yellow">
                    <CircleDollarSign size={20} />
                  </span>
                  <div>
                    <span>Remaining budget this month</span>
                    <strong>
                      {data.remaining_budget == null
                        ? "Create a budget"
                        : money(data.remaining_budget, currency)}
                    </strong>
                  </div>
                </Link>
              </div>
              <div className="overview-grid lower">
                <Panel
                  title="Recent transactions"
                  sub="Latest activity in this period"
                  action={
                    <Link to="/transactions" className="text-link">
                      View all
                    </Link>
                  }
                  className="recent-panel"
                >
                  {data.recent.length ? (
                    <TransactionTable items={data.recent.slice(0, 5)} />
                  ) : (
                    <Empty
                      title="No transactions in this period"
                      text="Start by adding a transaction or importing a bank CSV."
                    />
                  )}
                </Panel>
                <Panel
                  title="AI insights"
                  sub="What stands out in your finances"
                  action={
                    <span className="insight-heading-icon">
                      <Sparkles size={19} />
                    </span>
                  }
                  className="insight-panel"
                >
                  {data.insights.length ? (
                    <div className="insight-list">
                      {data.insights.slice(0, 3).map((item) => (
                        <div className="insight-item" key={item.key}>
                          <InsightIcon kind={item.kind} />
                          <div>
                            <strong>{item.title}</strong>
                            <p>{item.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Empty
                      title="Your insights will appear here"
                      text="Add transactions or budgets to see personalised observations."
                    />
                  )}
                  <Link to="/notifications" className="text-link insight-more">
                    View all insights
                  </Link>
                </Panel>
              </div>
              {data.budgets.length > 0 && (
                <Panel
                  title="Budget utilization"
                  sub="Recorded spending this month"
                  action={
                    <Link className="text-link" to="/budgets">
                      Manage budgets
                    </Link>
                  }
                >
                  <div className="overview-budgets">
                    {data.budgets.map((row) => (
                      <div key={row.id}>
                        <div className="line-between">
                          <strong>{row.category}</strong>
                          <span>{row.utilization}%</span>
                        </div>
                        <Progress
                          value={row.utilization}
                          status={row.status}
                          label={row.category}
                        />
                      </div>
                    ))}
                  </div>
                </Panel>
              )}
            </>
          )}
          <div className="equal-grid">
            <Panel
              title="Monthly spending trend"
              sub="Six months ending in the selected period"
            >
              <CashFlow
                points={data.monthly}
                currency={currency}
                granularity="month"
                mode="line"
              />
            </Panel>
            <Panel title="Savings growth" sub="Cumulative income less expenses">
              <CashFlow
                points={data.details}
                currency={currency}
                granularity={data.granularity}
                mode="area"
              />
            </Panel>
          </div>
          <Panel
            title="Daily expense heatmap"
            sub="Daily spending for the last three calendar months of the selected range"
          >
            <Heatmap key={currency + data.start + data.end} data={data.heatmap} start={data.start} end={data.end} />
          </Panel>
          {!analytics && (
            <Panel
              title="Actual vs. predicted spending"
              sub="Monthly spending forecast evaluation"
              action={
                <Link className="text-link" to="/predictions">
                  Forecast details
                </Link>
              }
            >
              <ForecastChart
                points={data.forecast_points}
                currency={currency}
              />
            </Panel>
          )}
          {analytics && (
            <Panel
              title="Unusual expenses"
              sub="Review transactions that stand out in your ledger"
              action={
                <Link to="/notifications?view=unusual" className="text-link">
                  <ScanLine size={16} /> Review activity
                </Link>
              }
            >
              <p className="helper-text">
                FinWise uses Isolation Forest to identify spending patterns
                worth reviewing. Matching payments are also flagged for you to
                check.
              </p>
            </Panel>
          )}
        </>
      )}
    </>
  );
}
