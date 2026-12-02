import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money, readable, type Currency, type Flow, type Point } from "./api";
import { Empty } from "./ui";

export const palette = [
  "#18ab8e",
  "#667de0",
  "#f5b55d",
  "#a887ed",
  "#54bce2",
  "#eb8c9b",
  "#768ba1",
  "#83c6a3",
];
const incomeColor = "#20b89a";
const expenseColor = "#9eadef";
const grid = "var(--line)";
const axis = "var(--muted)";
function short(value: number, currency: Currency) {
  if (value === 0) return "0";
  const symbol = { INR: "₹", USD: "$", EUR: "€", GBP: "£" }[currency];
  return (
    symbol +
    (Math.abs(value) >= 1000 ? Number((value / 1000).toFixed(1)) + "k" : value)
  );
}
const tooltipStyle = {
  border: "1px solid var(--line)",
  borderRadius: 10,
  background: "var(--card)",
  color: "var(--ink)",
  boxShadow: "0 6px 20px #11172b12",
};
const formatter = (currency: Currency) => (value: number) =>
  money(value, currency);
export function CashFlow({
  points,
  currency,
  granularity,
  mode = "bars",
}: {
  points: Flow[];
  currency: Currency;
  granularity: string;
  mode?: "bars" | "line" | "area";
}) {
  if (
    !points.length ||
    points.every((row) => row.income === 0 && row.expense === 0 && !row.savings)
  )
    return (
      <Empty
        title="No cash flow yet"
        text="Income and expenses will appear here when you add transactions."
      />
    );
  const formatted = points.map((row) => ({
    ...row,
    label: readable(
      row.period,
      granularity === "day"
        ? { day: "numeric", month: "short" }
        : granularity === "year"
          ? { year: "numeric" }
          : { month: "short" },
    ),
  }));
  const axes = [
    <CartesianGrid
      key="grid"
      stroke={grid}
      vertical={false}
      strokeDasharray="4 4"
    />,
    <XAxis
      key="x"
      dataKey="label"
      tick={{ fill: axis, fontSize: 12 }}
      tickLine={false}
      axisLine={false}
      tickMargin={11}
      minTickGap={13}
    />,
    <YAxis
      key="y"
      tick={{ fill: axis, fontSize: 11 }}
      tickLine={false}
      axisLine={false}
      width={49}
      tickFormatter={(value) => short(value, currency)}
    />,
    <Tooltip
      key="tooltip"
      formatter={formatter(currency)}
      contentStyle={tooltipStyle}
      cursor={{ fill: "var(--hover)" }}
    />,
  ];
  return (
    <div
      className="chart-canvas"
      aria-label={
        mode === "bars"
          ? "Income versus expenses chart"
          : mode === "area"
            ? "Savings growth chart"
            : "Spending trend chart"
      }
      role="img"
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        {mode === "bars" ? (
          <BarChart
            data={formatted}
            barGap={5}
            margin={{ top: 9, right: 5, bottom: 4, left: -7 }}
          >
            {axes}
            <Bar
              dataKey="income"
              name="Income"
              fill={incomeColor}
              radius={[5, 5, 0, 0]}
              maxBarSize={23}
              isAnimationActive={false}
            />
            <Bar
              dataKey="expense"
              name="Expenses"
              fill={expenseColor}
              radius={[5, 5, 0, 0]}
              maxBarSize={23}
              isAnimationActive={false}
            />
          </BarChart>
        ) : mode === "line" ? (
          <LineChart
            data={formatted}
            margin={{ top: 9, right: 10, bottom: 4, left: -7 }}
          >
            {axes}
            <Line
              type="monotone"
              dataKey="expense"
              name="Expenses"
              stroke="#667de0"
              strokeWidth={3}
              dot={{ r: 4 }}
            />
          </LineChart>
        ) : (
          <AreaChart
            data={formatted}
            margin={{ top: 9, right: 10, bottom: 4, left: -7 }}
          >
            <defs>
              <linearGradient id="savings-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={incomeColor} stopOpacity={0.3} />
                <stop
                  offset="100%"
                  stopColor={incomeColor}
                  stopOpacity={0.02}
                />
              </linearGradient>
            </defs>
            {axes}
            <Area
              dataKey="savings"
              name="Savings"
              type="monotone"
              fill="url(#savings-fill)"
              stroke={incomeColor}
              strokeWidth={3}
            />
          </AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
export function FlowLegend() {
  return (
    <div className="chart-legend">
      <span>
        <i style={{ background: incomeColor }} />
        Income
      </span>
      <span>
        <i style={{ background: expenseColor }} />
        Expenses
      </span>
    </div>
  );
}

export function Breakdown({
  data,
  currency,
}: {
  data: { category: string; amount: number }[];
  currency: Currency;
}) {
  if (!data.length)
    return (
      <Empty
        title="No expenses yet"
        text="Add an expense to see where your money goes."
      />
    );
  const total = data.reduce((sum, row) => sum + row.amount, 0);
  const shown =
    data.length > 5
      ? [
          ...data.slice(0, 4),
          {
            category: "Other categories",
            amount: data.slice(4).reduce((sum, row) => sum + row.amount, 0),
          },
        ]
      : data;
  return (
    <>
      <div className="donut-wrap">
        <div className="donut-center">
          <span>Total expenses</span>
          <strong>{money(total, currency)}</strong>
        </div>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <PieChart accessibilityLayer>
            <Pie
              data={shown}
              nameKey="category"
              dataKey="amount"
              cx="50%"
              cy="50%"
              innerRadius={58}
              outerRadius={78}
              cornerRadius={4}
              isAnimationActive={false}
              stroke="var(--card)"
              strokeWidth={2}
              paddingAngle={2}
              startAngle={90}
              endAngle={-270}
            >
              {shown.map((row, index) => (
                <Cell key={row.category} fill={palette[index]} />
              ))}
            </Pie>
            <Tooltip
              formatter={formatter(currency)}
              contentStyle={tooltipStyle}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="breakdown-list">
        {shown.map((row, index) => (
          <div key={row.category}>
            <span>
              <i style={{ background: palette[index] }} />
              {row.category}
            </span>
            <strong>{Math.round((row.amount / total) * 100)}%</strong>
          </div>
        ))}
      </div>
    </>
  );
}

export function ForecastChart({
  points,
  currency,
  weekly = false,
}: {
  points: Point[];
  currency: Currency;
  weekly?: boolean;
}) {
  if (!points.length)
    return (
      <Empty
        title="No evaluation chart yet"
        text={weekly ? "At least twelve complete weeks are needed for the weekly model comparison." : "At least eight complete months are needed for the monthly model comparison."}
      />
    );
  const formatted = points.map((row) => ({
    ...row,
    label: readable(row.period, weekly ? {day: "numeric", month: "short"} : {month: "short", year: "2-digit"}),
  }));
  return (
    <div
      className="chart-canvas"
      role="img"
      aria-label="Actual versus predicted spending during evaluation"
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart
          data={formatted}
          margin={{ top: 10, right: 15, bottom: 0, left: 0 }}
        >
          <CartesianGrid stroke={grid} vertical={false} strokeDasharray="4 4" />
          <XAxis
            dataKey="label"
            tick={{ fill: axis, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tick={{ fill: axis, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={54}
            tickFormatter={(value) => short(value, currency)}
          />
          <Tooltip
            formatter={formatter(currency)}
            contentStyle={tooltipStyle}
          />
          <Legend />
          <Line
            type="monotone"
            dataKey="actual"
            name="Actual"
            stroke={incomeColor}
            strokeWidth={3}
            dot={{ r: 4 }}
          />
          <Line
            type="monotone"
            dataKey="predicted"
            name="Predicted"
            stroke="#7689e5"
            strokeWidth={3}
            strokeDasharray="6 5"
            dot={{ r: 4 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
