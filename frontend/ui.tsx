import {
  cloneElement,
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./components/ui/dialog";
export { Progress } from "./components/ui/progress";
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Bell,
  Bus,
  Check,
  ChevronDown,
  CircleHelp,
  CreditCard,
  Film,
  GraduationCap,
  HeartPulse,
  House,
  Inbox,
  Lightbulb,
  LoaderCircle,
  Plane,
  Plus,
  ShoppingBag,
  ShoppingBasket,
  Sparkles,
  Target,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
} from "lucide-react";
import { api, message, type Profile } from "./api";

export const Workspace = createContext<{
  user: Profile;
  setUser: (user: Profile | null) => void;
  notify: (text: string, error?: boolean) => void;
}>(null!);
export const useWorkspace = () => useContext(Workspace);
export function useQuery<T>(path: string | null) {
  const [state, setState] = useState<{
    key: string | null;
    data?: T;
    error?: string;
  }>({ key: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setState({ key: path, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ key: path, error: message(error) });
      });
    return () => controller.abort();
  }, [path, version]);
  const current: { data?: T; error?: string } =
    path !== null && state.key === path ? state : {};
  return {
    ...current,
    loading: !!path && !current.data && !current.error,
    refresh: () => {
      if (current.error) setState({ key: path });
      setVersion((old) => old + 1);
    },
  };
}
export function Title({
  title,
  sub,
  actions,
}: {
  title: string;
  sub: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}
export function Panel({
  title,
  sub,
  action,
  children,
  className = "",
}: {
  title?: string;
  sub?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"panel " + className}>
      {title && (
        <div className="panel-heading">
          <div>
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Empty({
  title = "Nothing here yet",
  text,
  children,
}: {
  title?: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={23} />
      </div>
      <strong>{title}</strong>
      <p>{text}</p>
      {children}
    </div>
  );
}
export function ErrorState({
  text,
  retry,
}: {
  text: string;
  retry?: () => void;
}) {
  return (
    <div role="alert" className="error-state">
      <AlertTriangle size={17} /> {text}
      {retry && (
        <button className="btn secondary small" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}
export function Loading() {
  return (
    <div className="skeletons" role="status" aria-label="Loading">
      <div />
      <div />
      <div />
      <div />
    </div>
  );
}
export function Spinner() {
  return <LoaderCircle className="spin" size={16} />;
}
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="select-wrap">
      <select {...props} />
      <ChevronDown aria-hidden="true" size={14} />
    </div>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactElement<{ "aria-labelledby"?: string }>;
}) {
  const labelId = useId();
  return (
    <label className="field">
      <span id={labelId}>{label}</span>
      {cloneElement(children, { "aria-labelledby": labelId })}
    </label>
  );
}
export function Modal({
  title,
  description,
  close,
  children,
  wide = false,
}: {
  title: string;
  description: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent wide={wide}>
        <div className="modal-head">
          <div>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Confirm({
  title,
  description,
  action,
  close,
  children,
}: {
  title: string;
  description: string;
  action: () => Promise<void>;
  close: () => void;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={title} description={description} close={close}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            await action();
            close();
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
        {error && <ErrorState text={error} />}
        <div className="form-actions">
          <button className="btn secondary" type="button" onClick={close}>
            Cancel
          </button>
          <button className="btn danger" disabled={busy}>
            {busy && <Spinner />} Delete
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Brand({ small = false }: { small?: boolean }) {
  return (
    <div className="brand">
      <div className="mark">
        <Activity size={23} strokeWidth={2.5} />
      </div>
      {!small && (
        <span>
          FinWise<span className="brand-ai"> AI</span>
        </span>
      )}
    </div>
  );
}
export function CategoryIcon({ category }: { category: string }) {
  const map: Record<string, [typeof House, string]> = {
    "Food and Dining": [Utensils, "peach"],
    Groceries: [ShoppingBasket, "mint"],
    Shopping: [ShoppingBag, "lavender"],
    Transportation: [Bus, "blue"],
    Entertainment: [Film, "lavender"],
    Healthcare: [HeartPulse, "rose"],
    Education: [GraduationCap, "blue"],
    "Rent and Housing": [House, "blue"],
    "Electricity and Utilities": [Zap, "yellow"],
    Travel: [Plane, "blue"],
    Subscriptions: [CreditCard, "lavender"],
    Insurance: [CreditCard, "blue"],
    Investments: [TrendingUp, "mint"],
    Salary: [Banknote, "mint"],
  };
  const [Icon, color] = map[category] ?? [Wallet, "blue"];
  return (
    <span className={"category-icon " + color}>
      <Icon size={17} />
    </span>
  );
}
export function InsightIcon({ kind }: { kind: string }) {
  const Icon =
    kind.includes("Budget") || kind.includes("Unusual")
      ? AlertTriangle
      : kind.includes("Positive")
        ? TrendingUp
        : kind.includes("Subscription")
          ? Bell
          : kind.includes("Savings")
            ? Target
            : Lightbulb;
  return (
    <span
      className={
        "category-icon " + (Icon === AlertTriangle ? "yellow" : "mint")
      }
    >
      <Icon size={17} />
    </span>
  );
}
export function Toast({ text, error }: { text: string; error: boolean }) {
  return (
    <div className={"toast " + (error ? "failed" : "")} role="status">
      {error ? <AlertTriangle size={18} /> : <Check size={18} />} {text}
    </div>
  );
}
export const icons = {
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  CircleHelp,
  Sparkles,
};
