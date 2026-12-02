import { useState, type FormEvent } from "react";
import {
  CircleDollarSign,
  Flag,
  Pencil,
  Plus,
  Target,
  Trash2,
} from "lucide-react";
import {
  categories,
  message,
  money,
  query,
  readable,
  submit,
  today,
  type Budget,
  type Goal,
} from "./api";
import {
  CategoryIcon,
  Confirm,
  Empty,
  ErrorState,
  Field,
  Loading,
  Modal,
  Panel,
  Progress,
  Select,
  Spinner,
  Title,
  useQuery,
  useWorkspace,
} from "./ui";

function useForm(done: () => void) {
  const { notify } = useWorkspace();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (
    event: FormEvent<HTMLFormElement>,
    action: (input: Record<string, string>) => Promise<unknown>,
    success: string,
  ) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    const input = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as Record<string, string>;
    try {
      await action(input);
      notify(success);
      done();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run };
}
function EditorButtons({
  close,
  busy,
  text,
}: {
  close: () => void;
  busy: boolean;
  text: string;
}) {
  return (
    <div className="form-actions">
      <button type="button" className="btn secondary" onClick={close}>
        Cancel
      </button>
      <button className="btn primary" disabled={busy}>
        {busy && <Spinner />}
        {text}
      </button>
    </div>
  );
}
export function Budgets() {
  const { user, notify } = useWorkspace();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [edit, setEdit] = useState<Budget | "new">();
  const [remove, setRemove] = useState<Budget>();
  const state = useQuery<Budget[]>(
    month
      ? "/budgets?" + query({ currency: user.currency, month: month + "-01" })
      : null,
  );
  const finish = () => {
    setEdit(undefined);
    state.refresh();
  };
  const form = useForm(finish);
  const existing = typeof edit === "object" ? edit : undefined;
  return (
    <>
      <Title
        title="Budget planner"
        sub="Set monthly limits and see how much you have left to spend."
        actions={
          <button className="btn primary" onClick={() => setEdit("new")}>
            <Plus size={17} /> Create budget
          </button>
        }
      />
      <div className="inline-fields">
        <Field label="Budget month">
          <input
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          />
        </Field>
      </div>
      {state.loading && <Loading />}
      {state.error && <ErrorState text={state.error} retry={state.refresh} />}
      {state.data &&
        (state.data.length ? (
          <div className="planning-grid">
            {state.data.map((row) => (
              <Panel key={row.id} className="planning-card">
                <div className="planning-top">
                  {row.category === "All expenses" ? (
                    <span className="category-icon mint">
                      <CircleDollarSign size={18} />
                    </span>
                  ) : (
                    <CategoryIcon category={row.category} />
                  )}
                  <h2>{row.category}</h2>
                  <div className="row-actions">
                    <button
                      className="icon-btn"
                      aria-label={"Edit " + row.category}
                      onClick={() => setEdit(row)}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={"Delete " + row.category}
                      onClick={() => setRemove(row)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <div className="planning-amount">
                  {money(row.spent, user.currency)}{" "}
                  <span>of {money(row.amount, user.currency)}</span>
                </div>
                <Progress
                  status={row.status}
                  value={row.utilization}
                  label={row.category}
                />
                <div className="line-between plan-foot">
                  <span>
                    {money(Math.abs(row.remaining), user.currency)}{" "}
                    {row.remaining < 0 ? "over budget" : "remaining"}
                  </span>
                  <strong>{row.utilization}% used</strong>
                </div>
                {row.predicted != null && (
                  <p
                    className={
                      row.projected_overrun ? "mini-warning" : "helper-text"
                    }
                  >
                    {row.projected_overrun
                      ? "Projected overrun of " +
                        money(row.projected_overrun, user.currency)
                      : "Forecast spending of " +
                        money(row.predicted, user.currency)}
                  </p>
                )}
              </Panel>
            ))}
          </div>
        ) : (
          <Panel>
            <Empty
              title="No budgets this month"
              text="Start with an overall monthly limit or set a limit for a category."
            >
              <button className="btn primary" onClick={() => setEdit("new")}>
                <Plus size={16} /> Create budget
              </button>
            </Empty>
          </Panel>
        ))}
      {edit && (
        <Modal
          title={existing ? "Edit budget" : "Create monthly budget"}
          description={"Budget limits are set in " + user.currency + "."}
          close={() => setEdit(undefined)}
        >
          <form
            className="stack-form"
            onSubmit={(event) =>
              form.run(
                event,
                (input) =>
                  submit(
                    existing ? "/budgets/" + existing.id : "/budgets",
                    existing ? "PATCH" : "POST",
                    {
                      ...input,
                      month: input.month + "-01",
                      currency: user.currency,
                    },
                  ),
                existing ? "Budget updated." : "Budget created.",
              )
            }
          >
            <Field label="Category">
              <Select
                name="category"
                defaultValue={existing?.category ?? "All expenses"}
              >
                {[
                  "All expenses",
                  ...categories.filter((item) => item !== "Salary"),
                ].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </Select>
            </Field>
            <div className="form-grid">
              <Field label="Monthly limit">
                <input
                  name="amount"
                  type="number"
                  step=".01"
                  min=".01"
                  max="10000000"
                  defaultValue={existing?.amount}
                  required
                />
              </Field>
              <Field label="Month">
                <input
                  name="month"
                  type="month"
                  defaultValue={
                    existing?.month.slice(0, 7) ??
                    (month || today().slice(0, 7))
                  }
                  required
                />
              </Field>
            </div>
            {form.error && <ErrorState text={form.error} />}
            <EditorButtons
              close={() => setEdit(undefined)}
              busy={form.busy}
              text="Save budget"
            />
          </form>
        </Modal>
      )}
      {remove && (
        <Confirm
          title="Delete budget?"
          description={
            remove.category + " will be removed for the selected month."
          }
          close={() => setRemove(undefined)}
          action={async () => {
            await submit("/budgets/" + remove.id, "DELETE");
            state.refresh();
            notify("Budget deleted.");
          }}
        />
      )}
    </>
  );
}

export function Goals() {
  const { user, notify } = useWorkspace();
  const state = useQuery<Goal[]>(
    "/goals?" + query({ currency: user.currency }),
  );
  const [edit, setEdit] = useState<Goal | "new">();
  const [remove, setRemove] = useState<Goal>();
  const [contribute, setContribute] = useState<Goal>();
  const [history, setHistory] = useState<number>();
  const [removeContribution, setRemoveContribution] = useState<{
    goal: number;
    id: number;
  }>();
  const visibleHistory = state.data?.find((row) => row.id === history);
  const finish = () => {
    setEdit(undefined);
    setContribute(undefined);
    state.refresh();
  };
  const form = useForm(finish);
  const existing = typeof edit === "object" ? edit : undefined;
  return (
    <>
      <Title
        title="Savings goals"
        sub="Plan what you’re saving for and track each contribution."
        actions={
          <button className="btn primary" onClick={() => setEdit("new")}>
            <Plus size={17} /> New goal
          </button>
        }
      />
      {state.loading && <Loading />}
      {state.error && <ErrorState text={state.error} retry={state.refresh} />}
      {state.data &&
        (state.data.length ? (
          <div className="planning-grid">
            {state.data.map((row) => (
              <Panel key={row.id} className="planning-card goal-card">
                <div className="planning-top">
                  <span className="category-icon mint">
                    <Target size={18} />
                  </span>
                  <h2>{row.title}</h2>
                  <div className="row-actions">
                    <button
                      className="icon-btn"
                      aria-label={"Edit " + row.title}
                      onClick={() => setEdit(row)}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={"Delete " + row.title}
                      onClick={() => setRemove(row)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <div className="planning-amount">
                  {money(row.saved, user.currency)}{" "}
                  <span>of {money(row.amount, user.currency)}</span>
                </div>
                <Progress value={row.progress} label={row.title} />
                <div className="line-between plan-foot">
                  <span>Target {readable(row.target)}</span>
                  <strong>{row.progress}%</strong>
                </div>
                <dl className="detail-list">
                  <div>
                    <dt>Monthly contribution needed</dt>
                    <dd>{money(row.required, user.currency)}</dd>
                  </div>
                  <div>
                    <dt>Estimated completion</dt>
                    <dd>
                      {row.remaining === 0
                        ? "Goal reached"
                        : row.projected
                          ? readable(row.projected)
                          : "Add contributions"}
                    </dd>
                  </div>
                </dl>
                <div className="form-actions">
                  <button
                    className="btn secondary small"
                    onClick={() => setHistory(row.id)}
                  >
                    History
                  </button>
                  <button
                    className="btn primary small"
                    onClick={() => setContribute(row)}
                  >
                    <Plus size={15} /> Record contribution
                  </button>
                </div>
              </Panel>
            ))}
          </div>
        ) : (
          <Panel>
            <Empty
              title="Create your first savings goal"
              text="Choose a target amount and date, then record your progress."
            >
              <button className="btn primary" onClick={() => setEdit("new")}>
                <Flag size={16} /> Create goal
              </button>
            </Empty>
          </Panel>
        ))}
      {edit && (
        <Modal
          title={existing ? "Edit savings goal" : "Create a savings goal"}
          description="Set a target for money you want to put aside."
          close={() => setEdit(undefined)}
        >
          <form
            className="stack-form"
            onSubmit={(event) =>
              form.run(
                event,
                (input) =>
                  submit(
                    existing ? "/goals/" + existing.id : "/goals",
                    existing ? "PATCH" : "POST",
                    { ...input, currency: user.currency },
                  ),
                existing ? "Goal updated." : "Goal created.",
              )
            }
          >
            <Field label="Goal name">
              <input
                name="title"
                maxLength={100}
                defaultValue={existing?.title}
                placeholder="e.g. Emergency fund"
                required
              />
            </Field>
            <div className="form-grid">
              <Field label="Target amount">
                <input
                  name="amount"
                  type="number"
                  min=".01"
                  max="10000000"
                  step=".01"
                  required
                  defaultValue={existing?.amount}
                />
              </Field>
              <Field label="Target date">
                <input
                  name="target"
                  type="date"
                  required
                  defaultValue={existing?.target}
                />
              </Field>
            </div>
            {form.error && <ErrorState text={form.error} />}
            <EditorButtons
              close={() => setEdit(undefined)}
              busy={form.busy}
              text="Save goal"
            />
          </form>
        </Modal>
      )}
      {contribute && (
        <Modal
          title="Record contribution"
          description={
            "Add money set aside for " +
            contribute.title +
            ". Contributions do not change your ledger balance."
          }
          close={() => setContribute(undefined)}
        >
          <form
            className="stack-form"
            onSubmit={(event) =>
              form.run(
                event,
                (input) =>
                  submit(
                    "/goals/" + contribute.id + "/contributions",
                    "POST",
                    input,
                  ),
                "Contribution recorded.",
              )
            }
          >
            <div className="form-grid">
              <Field label="Contribution amount">
                <input
                  name="amount"
                  type="number"
                  min=".01"
                  max="10000000"
                  step=".01"
                  required
                />
              </Field>
              <Field label="Contribution date">
                <input
                  name="day"
                  type="date"
                  defaultValue={today()}
                  max={today()}
                  required
                />
              </Field>
            </div>
            {form.error && <ErrorState text={form.error} />}
            <EditorButtons
              close={() => setContribute(undefined)}
              busy={form.busy}
              text="Record contribution"
            />
          </form>
        </Modal>
      )}
      {visibleHistory && !removeContribution && (
        <Modal
          title="Contribution history"
          description={visibleHistory.title}
          close={() => setHistory(undefined)}
        >
          {visibleHistory.contributions.length ? (
            <div className="contributions">
              {visibleHistory.contributions
                .slice()
                .reverse()
                .map((row) => (
                  <div className="line-between" key={row.id}>
                    <span>{readable(row.day)}</span>
                    <strong>{money(row.amount, user.currency)}</strong>
                    <button
                      className="icon-btn"
                      aria-label={
                        "Delete contribution from " + readable(row.day)
                      }
                      onClick={() =>
                        setRemoveContribution({
                          goal: visibleHistory.id,
                          id: row.id,
                        })
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
            </div>
          ) : (
            <Empty text="There are no recorded contributions for this goal." />
          )}
        </Modal>
      )}
      {removeContribution && (
        <Confirm
          title="Delete contribution?"
          description="This amount will be removed from your goal’s progress."
          close={() => setRemoveContribution(undefined)}
          action={async () => {
            await submit(
              "/goals/" +
                removeContribution.goal +
                "/contributions/" +
                removeContribution.id,
              "DELETE",
            );
            state.refresh();
            notify("Contribution deleted.");
          }}
        />
      )}
      {remove && (
        <Confirm
          title="Delete savings goal?"
          description={
            remove.title + " and its contribution history will be removed."
          }
          close={() => setRemove(undefined)}
          action={async () => {
            await submit("/goals/" + remove.id, "DELETE");
            state.refresh();
            notify("Goal deleted.");
          }}
        />
      )}
    </>
  );
}
