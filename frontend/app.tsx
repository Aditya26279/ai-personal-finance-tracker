import { Component, lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  Activity,
  BarChart3,
  Bell,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  CircleDollarSign,
  FlaskConical,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  message,
  submit,
  setLedgerTimezone,
  type Profile,
  type Theme,
} from "./api";
import {
  Brand,
  ErrorState,
  Field,
  Loading,
  Spinner,
  Toast,
  Workspace,
  useQuery,
} from "./ui";
const Overview = lazy(() =>
  import("./dashboard").then((module) => ({ default: module.Overview })),
);
const AddTransaction = lazy(() =>
  import("./transactions").then((module) => ({
    default: module.AddTransaction,
  })),
);
const Transactions = lazy(() =>
  import("./transactions").then((module) => ({ default: module.Transactions })),
);
const Budgets = lazy(() =>
  import("./planning").then((module) => ({ default: module.Budgets })),
);
const Goals = lazy(() =>
  import("./planning").then((module) => ({ default: module.Goals })),
);
const Assistant = lazy(() =>
  import("./intelligence").then((module) => ({ default: module.Assistant })),
);
const Models = lazy(() =>
  import("./intelligence").then((module) => ({ default: module.Models })),
);
const Notifications = lazy(() =>
  import("./intelligence").then((module) => ({
    default: module.Notifications,
  })),
);
const PredictionsPage = lazy(() =>
  import("./intelligence").then((module) => ({
    default: module.PredictionsPage,
  })),
);
const Reports = lazy(() =>
  import("./settings").then((module) => ({ default: module.Reports })),
);
const Settings = lazy(() =>
  import("./settings").then((module) => ({ default: module.Settings })),
);

const navigation = [
  {
    group: "WORKSPACE",
    links: [
      ["/dashboard", "Overview", LayoutGrid],
      ["/transactions", "Transactions", ReceiptText],
      ["/analytics", "Expense analytics", BarChart3],
      ["/budgets", "Budget planner", CircleDollarSign],
      ["/goals", "Savings goals", Target],
    ],
  },
  {
    group: "INTELLIGENCE",
    links: [
      ["/predictions", "Predictions", TrendingUp],
      ["/assistant", "AI assistant", Sparkles],
      ["/models", "ML performance", FlaskConical],
    ],
  },
  {
    group: "MANAGE",
    links: [
      ["/reports", "Reports", Activity],
      ["/notifications", "Notifications", Bell],
      ["/settings", "Settings", Settings2],
    ],
  },
] as const;

type Begin = (user: Profile) => void;
type PublicOptions = {demo_enabled: boolean; password_reset_enabled: boolean};

class ScreenErrorBoundary extends Component<{children: ReactNode}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() {
    return {failed: true};
  }
  render() {
    return this.state.failed
      ? <ErrorState text="This page could not be loaded." retry={() => window.location.reload()} />
      : this.props.children;
  }
}
function DemoButton({
  begin,
  style = "primary",
  label = "Explore live demo",
}: {
  begin: Begin;
  style?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = useQuery<PublicOptions>("/options");
  if (options.data?.demo_enabled === false) return null;
  return (
    <div className="demo-action">
      <button
        className={"btn " + style}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            begin(await submit<Profile>("/auth/demo", "POST"));
          } catch (error) {
            setError(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <Sparkles size={17} />}{" "}
        {busy ? "Preparing demo…" : label}
      </button>
      {error && (
        <small className="demo-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
function Landing({ begin }: { begin: Begin }) {
  return (
    <div className="landing">
      <header className="marketing-nav">
        <Link to="/" aria-label="FinWise AI home">
          <Brand />
        </Link>
        <nav>
          <Link to="/login" className="btn ghost">
            Sign in
          </Link>
          <Link to="/register" className="btn primary">
            Create account
          </Link>
        </nav>
      </header>
      <main>
        <section className="landing-hero">
          <div className="landing-copy">
            <div className="landing-label">
              <span className="landing-label-dot" />
              <span>PERSONAL FINANCE TRACKER</span>
            </div>
            <h1>
              A clearer view of
              <br className="wide-break" /> <em>your money.</em>
            </h1>
            <p>
              Track everyday spending, plan for what’s next, and understand
              where your money goes with insights grounded in your own
              transactions.
            </p>
            <div className="hero-actions">
              <DemoButton begin={begin} />
              <Link className="btn secondary" to="/register">
                Create your account
              </Link>
            </div>
            <span className="hero-note">
              <ShieldCheck size={16} /> Manual entry and CSV import. No bank
              login required.
            </span>
          </div>
          <div className="landing-visual" aria-hidden="true">
            <div className="visual-orbit one" />
            <div className="visual-orbit two" />
            <div className="visual-orbit three" />
            <div className="visual-window">
              <div className="visual-window-top">
                <div className="mark">
                  <Activity size={20} />
                </div>
                <div>
                  <strong>Financial overview</strong>
                  <span>Cash flow</span>
                </div>
                <div className="visual-dots">•••</div>
              </div>
              <div className="visual-bars">
                <div className="visual-grid" />
                {[
                  [57, 32],
                  [71, 53],
                  [63, 40],
                  [89, 59],
                  [72, 42],
                  [98, 66],
                  [90, 51],
                ].map(([income, expense], index) => (
                  <div key={index}>
                    <span style={{ height: income + "%" }} />
                    <span style={{ height: expense + "%" }} />
                  </div>
                ))}
              </div>
              <div className="visual-legend">
                <span>
                  <i />
                  Income
                </span>
                <span>
                  <i />
                  Expenses
                </span>
              </div>
            </div>
            <div className="visual-chip">
              <span className="category-icon mint">
                <TrendingUp size={20} />
              </span>
              <div>
                <strong>Spending forecast</strong>
                <span>Powered by your history</span>
              </div>
            </div>
            <div className="visual-sticker">
              <Target size={25} />
            </div>
          </div>
        </section>
        <section className="landing-features" aria-label="Features">
          <div>
            <span className="category-icon mint">
              <Wallet size={21} />
            </span>
            <h2>See the full picture</h2>
            <p>
              Bring income and expenses together and review where you spend.
            </p>
          </div>
          <div>
            <span className="category-icon lavender">
              <TrendingUp size={21} />
            </span>
            <h2>Plan for next month</h2>
            <p>
              Compare historical spending and forecasts with your budget limits.
            </p>
          </div>
          <div>
            <span className="category-icon blue">
              <Target size={21} />
            </span>
            <h2>Save towards your goals</h2>
            <p>
              Track contributions and see what it takes to reach each target.
            </p>
          </div>
        </section>
      </main>
      <footer className="landing-footer">
        <Brand />
        <span>Intelligent personal finance</span>
      </footer>
    </div>
  );
}

function Auth({
  mode,
  begin,
  onReset,
}: {
  mode: "login" | "register" | "forgot" | "reset";
  begin: Begin;
  onReset: () => void;
}) {
  const [params] = useSearchParams();
  const resetLocation = useLocation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const login = mode === "login",
    register = mode === "register",
    forgot = mode === "forgot",
    reset = mode === "reset";
  const options = useQuery<PublicOptions>(forgot ? "/options" : null);
  const token = new URLSearchParams(resetLocation.hash.slice(1)).get("token") || params.get("token") || "";
  const title = login
    ? "Welcome back"
    : register
      ? "Create an account"
      : forgot
        ? "Reset your password"
        : "Choose a new password";
  const subtitle = login
    ? "Sign in to access your personal ledger."
    : register
      ? "Start tracking your finances in one place."
      : forgot
        ? "Enter your email to request a secure reset link."
        : "Use a password with at least 12 characters.";
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (forgot)
        setConfirmation(
          (await submit<{ message: string }>("/auth/forgot", "POST", data))
            .message,
        );
      else if (reset) {
        await submit("/auth/reset", "POST", { ...data, token });
        onReset();
        navigate("/login", {
          replace: true,
          state: {
            confirmation: "Password updated. Sign in with your new password.",
          },
        });
      } else begin(await submit<Profile>("/auth/" + mode, "POST", data));
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  const status = useLocation().state?.confirmation;
  return (
    <div className="auth-page">
      <div className="auth-side">
        <Link to="/" aria-label="FinWise AI home">
          <Brand />
        </Link>
        <div>
          <h2>
            Know where
            <br />
            your money goes.
          </h2>
          <p>
            Manage your ledger, budgets, and savings goals from one private
            workspace.
          </p>
        </div>
        <span className="hero-note">
          <ShieldCheck size={18} /> Your ledger is private to your account.
        </span>
      </div>
      <main className="auth-main">
        <div className="auth-card">
          <Link to="/" className="mobile-brand" aria-label="FinWise AI home">
            <Brand />
          </Link>
          <h1>{title}</h1>
          <p>{subtitle}</p>
          {status && (
            <div className="suggestion" role="status">
              {status}
            </div>
          )}
          {confirmation ? (
            <div className="suggestion" role="status">
              {confirmation}
            </div>
          ) : (
            <form className="stack-form" onSubmit={send}>
              {register && (
                <Field label="Full name">
                  <input
                    name="name"
                    autoComplete="name"
                    maxLength={80}
                    required
                  />
                </Field>
              )}
              {!reset && (
                <Field label="Email address">
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                  />
                </Field>
              )}
              {!forgot && (
                <Field label="Password">
                  <input
                    type="password"
                    name="password"
                    required
                    minLength={login ? 1 : 12}
                    maxLength={128}
                    autoComplete={login ? "current-password" : "new-password"}
                  />
                </Field>
              )}
              {register && (
                <p className="helper-text">Use at least 12 characters.</p>
              )}
              {login && (
                <Link className="text-link auth-forgot" to="/forgot">
                  Forgot password?
                </Link>
              )}
              {reset && !token && (
                <ErrorState text="Open the reset link from your email, or request a new link." />
              )}
              {forgot && options.error && <ErrorState text={options.error} retry={options.refresh} />}
              {forgot && options.data?.password_reset_enabled === false && <ErrorState text="Password reset email is unavailable on this FinWise instance." />}
              {error && <ErrorState text={error} />}
              <button
                className="btn primary full-width"
                disabled={busy || (reset && !token) || (forgot && !options.data?.password_reset_enabled)}
              >
                {busy && <Spinner />}
                {login
                  ? "Sign in"
                  : register
                    ? "Create account"
                    : reset
                      ? "Save password"
                      : "Send reset link"}
              </button>
            </form>
          )}
          {login && (
            <>
              <div className="auth-divider">or</div>
              <DemoButton style="secondary" begin={begin} />
            </>
          )}
          <div className="auth-links">
            {login ? (
              <>
                New to FinWise? <Link to="/register">Create an account</Link>
              </>
            ) : register ? (
              <>
                Already registered? <Link to="/login">Sign in</Link>
              </>
            ) : (
              <Link to="/login">Back to sign in</Link>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function Shell({
  user,
  setUser,
  notify,
}: {
  user: Profile;
  setUser: (user: Profile | null) => void;
  notify: (text: string, error?: boolean) => void;
}) {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("finwise-sidebar") === "collapsed",
  );
  const [drawer, setDrawer] = useState(false);
  const drawerClose = useRef<HTMLButtonElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const matched = navigation
    .flatMap((group) => [...group.links])
    .find(
      ([path]) =>
        location.pathname === path || location.pathname.startsWith(path + "/"),
    );
  useEffect(() => {
    setDrawer(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    if (!drawer) return;
    drawerClose.current?.focus();
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const desktop = matchMedia("(min-width: 951px)");
    const onDesktop = () => { if (desktop.matches) setDrawer(false); };
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawer(false);
        requestAnimationFrame(() => drawerTrigger.current?.focus());
      }
    };
    window.addEventListener("keydown", close);
    desktop.addEventListener("change", onDesktop);
    return () => {
      document.body.style.overflow = bodyOverflow;
      desktop.removeEventListener("change", onDesktop);
      window.removeEventListener("keydown", close);
    };
  }, [drawer]);
  const dark =
    user.theme === "dark" ||
    (user.theme === "system" &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  async function toggleTheme() {
    const theme: Theme = dark ? "light" : "dark";
    try {
      setUser(
        await submit<Profile>("/profile", "PATCH", {
          theme,
        }),
      );
    } catch (error) {
      notify(message(error), true);
    }
  }
  async function logout() {
    try {
      await submit("/auth/logout", "POST");
      setUser(null);
      navigate("/", { replace: true });
      notify("Signed out.");
    } catch (error) {
      notify(message(error), true);
    }
  }
  const initial = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((name) => name[0].toUpperCase())
    .join("");
  return (
    <Workspace.Provider value={{ user, setUser, notify }}>
      <div
        className={
          "shell " +
          (collapsed ? "collapsed " : "") +
          (drawer ? "drawer-open" : "")
        }
      >
        {drawer && (
          <button
            className="sidebar-scrim"
            aria-label="Close navigation"
            onClick={() => setDrawer(false)}
          />
        )}
        <aside className="sidebar">
          <div className="side-head">
            <Link
              to="/dashboard"
              className="side-brand"
              aria-label="FinWise AI dashboard"
            >
              <Brand />
            </Link>
            <button
              ref={drawerClose}
              className="icon-btn side-close"
              aria-label="Close navigation"
              onClick={() => setDrawer(false)}
            >
              <X size={22} />
            </button>
          </div>
          <nav className="side-nav" aria-label="Main navigation">
            {navigation.map((group) => (
              <div className="nav-group" key={group.group}>
                <div className="nav-label">{group.group}</div>
                {group.links.map(([to, label, Icon]) => (
                  <NavLink
                    key={to}
                    to={to}
                    aria-label={label}
                    title={collapsed ? label : undefined}
                  >
                    <Icon size={18} />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="side-footer">
            <div className="side-account">
              <div className="avatar">{initial}</div>
              <div>
                <strong>{user.name}</strong>
                <span>
                  {user.demo ? "Demo workspace" : "Personal workspace"}
                </span>
              </div>
              <button
                className="icon-btn"
                aria-label="Sign out"
                title="Sign out"
                onClick={logout}
              >
                <LogOut size={17} />
              </button>
            </div>
            <button
              className="collapse-btn"
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => {
                setCollapsed(!collapsed);
                localStorage.setItem(
                  "finwise-sidebar",
                  collapsed ? "expanded" : "collapsed",
                );
              }}
            >
              {collapsed ? (
                <ChevronsRight size={18} />
              ) : (
                <ChevronsLeft size={18} />
              )}
              <span>Collapse sidebar</span>
            </button>
          </div>
        </aside>
        <div className="workspace" inert={drawer}>
          <header className="topbar">
            <div className="top-crumb">
              <button
                ref={drawerTrigger}
                aria-expanded={drawer}
                className="icon-btn menu-toggle"
                aria-label="Open navigation"
                onClick={() => setDrawer(true)}
              >
                <Menu size={22} />
              </button>
              <span className="crumb-root">Workspace</span>
              <span className="crumb-divider">/</span>
              <strong>{matched?.[1] ?? "Overview"}</strong>
            </div>
            <div className="top-actions">
              {user.demo && (
                <span className="demo-badge">
                  <span /> Synthetic demo
                </span>
              )}
              <button
                className="icon-btn top-theme"
                aria-label={
                  dark ? "Switch to light mode" : "Switch to dark mode"
                }
                title={dark ? "Switch to light mode" : "Switch to dark mode"}
                onClick={toggleTheme}
              >
                {dark ? <Sun size={19} /> : <Moon size={19} />}
              </button>
              <Link
                className="icon-btn"
                to="/notifications"
                aria-label="Notifications"
              >
                <Bell size={19} />
              </Link>
              <span className="top-divider" />
              <Link
                className="top-avatar"
                to="/settings"
                aria-label="Profile and settings"
              >
                <span className="avatar">{initial}</span>
                <ChevronDown size={14} />
              </Link>
            </div>
          </header>
          <main className="workspace-main" id="main">
            <motion.div
              className="screen"
              key={location.pathname}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.17 }}
            >
              <Suspense fallback={<Loading />}>
                <ScreenErrorBoundary key={location.pathname}>
                <Routes>
                  <Route path="/dashboard" element={<Overview />} />
                  <Route path="/transactions" element={<Transactions />} />
                  <Route
                    path="/transactions/new"
                    element={<AddTransaction />}
                  />
                  <Route path="/analytics" element={<Overview analytics />} />
                  <Route path="/predictions" element={<PredictionsPage />} />
                  <Route path="/budgets" element={<Budgets />} />
                  <Route path="/goals" element={<Goals />} />
                  <Route path="/assistant" element={<Assistant />} />
                  <Route path="/reports" element={<Reports />} />
                  <Route path="/notifications" element={<Notifications />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/models" element={<Models />} />
                  <Route
                    path="*"
                    element={<Navigate replace to="/dashboard" />}
                  />
                </Routes>
                </ScreenErrorBoundary>
              </Suspense>
            </motion.div>
          </main>
        </div>
      </div>
    </Workspace.Provider>
  );
}

export function App() {
  const [user, setUser] = useState<Profile | null>();
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState<{
    text: string;
    error: boolean;
    id: number;
  }>();
  const [version, setVersion] = useState(0);
  const startupProfile = useRef<AbortController>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const notify = (text: string, error = false) =>
    setNotice({ text, error, id: Date.now() });
  useEffect(() => {
    const controller = new AbortController();
    startupProfile.current = controller;
    api<Profile>("/profile", { signal: controller.signal })
      .then((profile) => {
        if (controller.signal.aborted) return;
        setLedgerTimezone(profile.ledger_timezone);
        setUser(profile);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setUser(null);
        if (!(error instanceof ApiError && error.status === 401))
          setFailure(message(error));
      });
    return () => controller.abort();
  }, [version]);
  useEffect(() => {
    const expire = () => setUser((current) => (current ? null : current));
    window.addEventListener("finwise-session-expired", expire);
    return () => window.removeEventListener("finwise-session-expired", expire);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(undefined), 4200);
    return () => clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    const theme = user?.theme ?? "light";
    document.documentElement.dataset.theme = theme;
  }, [user?.theme]);
  const begin = (profile: Profile) => {
    startupProfile.current?.abort();
    setLedgerTimezone(profile.ledger_timezone);
    setUser(profile);
    setFailure("");
    navigate(
      typeof location.state?.from === "string" &&
        /^\/(?!\/)/.test(location.state.from)
        ? location.state.from
        : "/dashboard",
      { replace: true },
    );
  };
  const route = location.pathname === "/";
  return (
    <>
      {user === undefined && !route ? (
        <main className="startup">
          <Brand />
          <Loading />
        </main>
      ) : user && location.pathname !== "/reset" ? (
        <Shell user={user} setUser={setUser} notify={notify} />
      ) : (
        <>
          <Routes>
            <Route path="/" element={<Landing begin={begin} />} />
            {(["login", "register", "forgot", "reset"] as const).map((mode) => (
              <Route
                path={"/" + mode}
                key={mode}
                element={<Auth key={mode} mode={mode} begin={begin} onReset={() => setUser(null)} />}
              />
            ))}
            <Route
              path="*"
              element={
                <Navigate
                  replace
                  to="/login"
                  state={{ from: location.pathname + location.search }}
                />
              }
            />
          </Routes>
          {failure && (
            <div className="connection-error">
              <ErrorState
                text={failure}
                retry={() => {
                  setFailure("");
                  setUser(undefined);
                  setVersion(version + 1);
                }}
              />
            </div>
          )}
        </>
      )}
      <AnimatePresence>
        {notice && (
          <motion.div
            key={notice.id}
            initial={{ opacity: 0, y: 9 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 7 }}
          >
            <Toast text={notice.text} error={notice.error} />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
