# FinWise AI

FinWise AI is a personal finance tracker for manual entry and bank CSV imports. A private ledger makes it possible to track cash flow, compare spending against a budget, and build forecasts from actual transaction history. A one-click synthetic workspace lets you demonstrate every analytics module without connecting a financial account.

## Run locally

Use Python 3.13 or newer and Node.js 22 or newer.

### Windows PowerShell

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
npm.cmd ci
.venv/Scripts/python.exe -m alembic upgrade head
.venv/Scripts/python.exe -m backend.manage train
npm.cmd run build
.venv/Scripts/python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

### macOS and Linux

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
.venv/bin/python -m alembic upgrade head
.venv/bin/python -m backend.manage train
npm run build
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open [FinWise locally](http://127.0.0.1:8000) and choose **Explore live demo**. A fresh demo contains up to 19 calendar months of generated transactions, including 18 complete months, along with budgets, monthly subscriptions, and savings contributions. Each demo session has its own database account and editable synthetic records. Personal accounts start empty.

For frontend development, run `npm run dev` while FastAPI runs on port 8000. Vite serves the UI at [port 5173](http://127.0.0.1:5173) and forwards API calls. Use the frontend URL as `APP_URL` if you want reset links to open Vite. FastAPI documents its endpoints at [Swagger UI](http://127.0.0.1:8000/api/docs) and [OpenAPI JSON](http://127.0.0.1:8000/api/openapi.json).

### Configuration

Local development uses SQLite in `finwise.sqlite3` and creates a random signing key under `.model/` unless you provide one. Copy [.env.example](.env.example) to `.env` when you need to override defaults.

| Setting | Purpose |
| --- | --- |
| `APP_URL` | Origin used for browser requests and password-reset links. If port 8000 is busy, set this to the new origin and use the same port when starting Uvicorn. |
| `DATABASE_URL` | Database connection string. Defaults to `sqlite:///./finwise.sqlite3`. |
| `JWT_SECRET` | Persistent signing key of at least 32 bytes. Required for public deployments. |
| `APP_TIMEZONE` | Time zone used for ledger dates. Defaults to `Asia/Kolkata`. |
| `MODEL_DIR` | Directory for trained artifacts. Defaults to `.model/`. |
| `DEMO_ENABLED` | Enables the isolated synthetic demo. Defaults to `true`. |
| `SMTP_*` | Enables password reset email when a valid relay and sender are configured. See deployment notes for TLS requirements. |

## Ledger and reports

- Dashboard and analytics show cash flow, net savings, category spending, trends, a daily heatmap, month-to-date comparison and budget usage. The combined dashboard defaults to six months and can switch to day, week, month, year, or custom dates. The balance is cumulative recorded income less expenses through today. Future-dated entries remain visible in the ledger as planned activity and are excluded from actual dashboard, report, and budget totals.
- Edit transactions, store notes, and track monthly repeats. Due installments are recorded on the next authenticated ledger request. Dates such as the 31st fall on the last day of shorter months. Changing an installment keeps the existing schedule in place unless you choose to stop it. Deleting an installment also offers a separate choice to stop the series. An exported transaction CSV contains ledger snapshots. Account JSON keeps active schedules separately so a CSV re-import cannot multiply schedules.
- CSV import requires UTF-8 with `title,amount,kind,day` columns. Days use ISO dates such as `2026-11-26`, and amounts are positive decimal numbers. Optional fields include `category,payment,description,notes,recurring,currency`. Try the [example CSV](data/example-bank.csv). Each import previews invalid rows and possible duplicates. Repeated normalized title, amount, date, type and currency count as a match. The import accepts up to 1,000 rows and skips duplicates unless explicitly included.
- INR is the default and uses Indian number grouping. A currency preference switches between separate ledgers. FinWise does not convert currencies. Savings goal contributions track allocations and do not change the transaction balance.
- Download PDF or CSV summaries for monthly, annual, category, cash-flow, budget, goal, and forecast reporting. Export all supported currencies and editable account records as JSON from Settings.

## Project layout

| Path | Purpose |
| --- | --- |
| `frontend/` | React screens, reusable components, and charts |
| `backend/` | FastAPI, authentication, ledger, reports, and machine learning |
| `migrations/` | Alembic schema migrations and category seeds |
| `data/` | Synthetic merchant descriptions and an example bank CSV |
| `tests/` and `e2e/` | Python regression tests and Playwright browser tests |
| `AUDIT.md` | Technical audit, measured model results, and limitations |

## Architecture

The frontend uses React, TypeScript, Vite, Tailwind, shadcn/ui Dialog and Progress compositions, Recharts, Lucide, and Framer Motion. Its reusable UI components live in `frontend/ui.tsx`. FastAPI owns input validation, authorization and financial calculation. SQLAlchemy persists ledger data to SQLite locally or PostgreSQL in deployment. Alembic creates the schema, seeds categories, and applies versioned changes.

```text
React browser UI -> same-origin FastAPI -> SQLAlchemy -> SQLite / PostgreSQL
                               |-> categorization, forecasting and outlier detection
                               |-> local assistant queries and CSV/PDF reports
                               |-> SMTP for password resets
```

| Data | Tables |
| --- | --- |
| Identity and access | `users`, `user_settings`, `sessions`, `password_resets` |
| Owned ledger | `accounts`, `transactions`, `recurring_transactions`, shared `categories` |
| Planning | `budgets`, `savings_goals`, `savings_contributions` |
| Intelligence | `notifications`, `expense_predictions`, `ai_insights`, `model_feedback`, `model_training_history` |

Queries scope financial rows to the authenticated user. Positive amounts use integer minor units, and user deletion cascades to owned records. JWTs are signed and checked against a revocable server-side session. Passwords use Argon2. Cross-origin mutations are rejected. Public and compute-intensive endpoints have per-IP limits and request size bounds.

## Machine learning

- **Categorization.** The dataset generator creates 900 text examples from 90 synthetic merchant descriptions across 15 categories. It uses 540 training, 180 validation, and 180 held-out wording examples. Lowercasing and normalization feed TF-IDF word unigrams and bigrams. Logistic Regression, Multinomial Naive Bayes and Random Forest are compared by macro F1, then the selected model is refitted on training and validation data. The known-merchant holdout measures recognition under new phrasing. A separate set of 45 synthetic examples measures performance on unseen merchants. The trained pipeline is saved to Joblib. The performance page shows both sets of measured results and the confusion matrix. See the [technical audit](AUDIT.md) for the measured results and data split. The shared model trains on synthetic data only. User corrections are stored as account-owned feedback and can be exported for future private training.
- **Forecasting.** Pandas aggregates complete periods with zero fills over the observed span. Features combine lagged spend, rolling spend, income, frequency, recurring spend, and seasonal terms when enough history exists. Moving average, Linear Regression, and Random Forest Regression are evaluated in time order. A seasonal naive candidate is eligible when there is enough training history. The validation window selects the model by MAE. A later untouched window measures test MAE, RMSE and R² where variance permits. Validation, test, and live forecasts all use a two-period horizon. At each evaluation origin only earlier ledger history is available. Live estimates also account for known recurring commitments, future-dated expenses already entered in the ledger, and spending recorded so far. Insights show the history used, evaluation chart, forecast date, and approximate uncertainty. Two to seven complete months, or two to eleven complete weeks, use a labeled moving-average baseline. Shorter histories show an insufficient-data state.
- **Unusual expenses.** Isolation Forest uses amount, amount relative to category, day-of-week, and daily transaction count. Recent category spikes and identical-looking payments add independent signals. Dismissed flags stay dismissed. Alerts identify expenses worth reviewing.
- **Assistant and insights.** The assistant extracts supported intents, periods, and categories with local language rules and queries only your ledger. Rules and model results power budget alerts, month-to-date changes, subscription reminders, savings opportunities, and unusual spending observations. FinWise does not need external AI or bank access. Results are informational estimates.

To regenerate data or assign the restricted retraining role, use:

```text
python -m backend.manage synthetic ./output
python -m backend.manage train
python -m backend.manage evaluate --as-of 2026-12-02
python -m backend.manage admin registered@example.com
python -m backend.manage admin registered@example.com --revoke
python -m backend.manage prune
```

An operator grants the administrator role to an existing account. Include `prune` in routine deployment maintenance to remove expired demo accounts and sessions. Keep the model directory writable only by the application operator. Load Joblib artifacts only from your trusted training process.

## Deploy with PostgreSQL

Copy `.env.example` to `.env`. For the included Docker Compose stack, set `POSTGRES_PASSWORD`, `COMPOSE_DATABASE_URL`, and `JWT_SECRET`. The database URL is `postgresql+psycopg://finwise:<url-encoded-password>@db:5432/finwise`. Run `docker compose up --build`. The image builds the frontend, runs migrations, and serves the browser and API from one origin on port 8000. Model artifacts and PostgreSQL data use separate Docker volumes.

For a public deployment, terminate HTTPS at a trusted reverse proxy, set `APP_URL` to the public HTTPS origin, set `COOKIE_SECURE=true`, and set an explicit database URL. Run a single migration job before starting multiple replicas. Apply shared rate limits at the proxy if running multiple replicas. SMTP parameters in `.env.example` configure account recovery. Messages contain a single-use 30-minute link. Resetting a password revokes existing sessions. For local recovery tests, use a local SMTP catcher and disable STARTTLS only for a loopback test service without SMTP credentials. Remote SMTP requires STARTTLS with normal certificate and hostname verification.

## Verification

```text
python -m alembic check
python -m pytest -q
npm run build
npx playwright install chromium
npm run test:e2e
```

Run the Python commands with the virtual environment active or use its Python executable from the setup section. Start the built app with a separate test database before running Playwright. Playwright defaults to `http://127.0.0.1:8000`. Set `FINWISE_E2E_URL` if the test server uses another origin. Use `FINWISE_BROWSER_CHANNEL=chrome` or `msedge` to run against an existing Chrome or Edge installation. API tests use an isolated temporary SQLite database.

Synthetic classifier scores cannot establish real-world accuracy. Forecast intervals are heuristic, especially when history is short or future transactions are unrecorded. The assistant supports finance-specific questions and period phrases. Merchant-held-out validation with opt-in real data, richer locale support, and database-backed shared throttling are possible extensions.

