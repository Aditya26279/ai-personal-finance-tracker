# FinWise AI technical audit

## Outcome

The audit covered the React views and shared UI components, 42 API operations, 16 SQLAlchemy tables and their migrations, session and recovery flows, and each machine-learning pipeline. The corrected app was built and run against the SQLite ledger. The dashboards, assistant, forecasts, alerts, and reports read account-scoped data. The landing-page graphic is illustrative.

## Feature completion

| Feature | Outcome |
| --- | --- |
| Landing page, sign-in, registration, workspace navigation and settings | Protected navigation, session persistence, logout, local theme and currency preferences, account deletion and data export are implemented. The mobile drawer restores keyboard focus on Escape. Lazy-loaded screens have a recoverable error state. |
| Password recovery | New reset requests replace prior requests. A completed reset revokes existing sessions. Reset links carry the token in the URL fragment and can be used from a signed-in session. The recovery page displays the configuration error when SMTP is unavailable. |
| Transactions and recurring schedules | Manual entry, search, filters, editing, deletion, automatic category suggestions and recurring installments are implemented. An occurrence edit preserves the underlying schedule. Stopping a series preserves the history used for analytics. |
| CSV import and export | The import screen downloads a valid template and rejects files with invalid UTF-8. Preview shows invalid and duplicate rows. Import reconciles due installments before the duplicate check. An exported transaction CSV represents ledger rows, so re-import does not recreate schedules. Active schedules are available in the account JSON export. |
| Dashboard and expense analytics | Totals, charts and historical reports exclude future-dated entries. Those entries remain visible as planned in the ledger. Financial totals aggregate integer minor units. Monthly comparison remains month-to-date when a separate custom period is selected. The heatmap respects the range and scales to visible values. |
| Budget and savings goals | A budget exceeding its limit by even one minor unit receives the exceeded status. Minimum goal contributions round up to the next minor unit. Savings contributions track allocations without changing the ledger balance. |
| Predictions and model performance | Both expose monthly and weekly two-period-ahead evaluation from the live forecasting pipeline. Later observed values are excluded from each forecast's inputs at its origin. Classification compares measured results and exposes an error state when the model is unavailable. Manual categories remain usable. |
| Financial assistant, activity and reports | The assistant reads the signed-in ledger and now answers salary questions using recorded salary income. Alerts, subscription reminders and anomaly review are driven by ledger data. Reports have an explicit closing balance for the report period and use data available through that period. |
| Database and deployment | Migration `0004` preserves recurring occurrences still linked to schedules. Readiness checks the migrated database. Password recovery and relevant ledger mutations serialize writes on the user before checking mutable data. Public application origins require HTTPS and secure cookies. |

## Classification results

Training ran on 2 December 2026 using 900 synthetic descriptions across 15 categories. The candidate comparison used 540 training examples and 180 validation examples. The selected model was refitted on both sets and then scored on 180 held-out descriptions. The three candidates tied on validation macro F1, and the first candidate in the deterministic ordering, Logistic Regression, was selected.

| Evaluation | Examples | Accuracy | Macro precision | Macro recall | Macro F1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Logistic Regression validation | 180 | 100% | 100% | 100% | 100% |
| Multinomial Naive Bayes validation | 180 | 100% | 100% | 100% | 100% |
| Random Forest validation | 180 | 100% | 100% | 100% | 100% |
| Selected model, held-out wording | 180 | 100% | 100% | 100% | 100% |
| Selected model, separate synthetic merchants | 45 | 97.78% | 98.33% | 97.78% | 97.71% |

The held-out wording set shares merchant identities with training. The separate merchant benchmark was 44 of 45 and still includes vocabulary shared with the training set. Both results describe synthetic data. The confidence shown during entry is the classifier's uncalibrated probability.

## Forecast results

The benchmark used the reproducible INR demo ledger as of 2 December 2026. Model selection minimized validation MAE. Held-out testing used two-period-ahead predictions before the final all-history fit. Live forecasts also account for known upcoming commitments and the recorded portion of the current period.

| Horizon | Complete periods | Validation winner | Validation MAE | Test observations | Test MAE | Test RMSE | Test R² |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Monthly | 18 | Moving average | ₹6,335.67 | 3 | ₹4,869.37 | ₹5,689.83 | −9.613 |
| Weekly | 78 | Random Forest Regression | ₹8,205.00 | 15 | ₹8,303.51 | ₹11,665.51 | −1.209 |

Monthly validation MAE was ₹7,397.62 for Linear Regression and ₹7,456.85 for Random Forest Regression. Weekly validation MAE was ₹9,315.97 for the moving average and ₹8,510.96 for Linear Regression.

Both negative R² values indicate larger squared errors than the holdout-mean reference for these samples. That reference uses test outcomes retrospectively. The small monthly test window makes its R² especially sensitive to the observed variance. Forecast ranges are heuristic and should be treated as rough planning estimates.

## Verification

- The production React build passed. All 19 Python tests and 7 Chrome end-to-end tests passed. Browser runs covered desktop, 390px, and 320px workflows, including a simulated category service outage.
- SQLite reached migration `0004`. Its integrity check passed and the foreign-key check returned zero violations. PostgreSQL 18 passed migration, schema consistency, synthetic demo, forecast, PDF export, and account deletion checks.
- A temporary loopback SMTP receiver accepted the reset message. The delivered token changed the password and revoked the existing session. The production SMTP provider remains deployment configuration.
- `npm audit` and `pip-audit` reported zero known advisories for the checked dependency versions. These checks cover reported package advisories.

## Remaining limitations

- Real-world classification and forecast accuracy remain unknown. The supplied benchmarks are synthetic. Categories without enough history use the baseline or display insufficient data. Unsupervised anomaly detection has no labeled precision or recall benchmark.
- Password reset delivery requires configured SMTP. Registration uses a duplicate-email response and does not verify email ownership. Rate limits are per process, so multi-replica deployments must enforce shared rate limits at the proxy.
- The recurrence migration can infer historical occurrences only from schedules still linked when the migration runs. Previously removed schedule links cannot be reconstructed from the existing ledger.
- The assistant supports defined financial intents and relative periods. It does not offer open-ended financial advice.
- The PostgreSQL runtime and migrations were checked directly. The Docker Compose deployment depends on the target host's Docker, SMTP and TLS configuration.

## Local PowerShell commands

Run these commands from the project directory in a fresh local environment with Python 3.13 or newer and Node 22 or newer. The example uses port 8043 to leave the running preview on 8042 available.

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
npm.cmd ci
.venv/Scripts/python.exe -m alembic upgrade head
.venv/Scripts/python.exe -m backend.manage train
.venv/Scripts/python.exe -m backend.manage evaluate --as-of 2026-12-02
npm.cmd run build
$env:APP_URL = 'http://127.0.0.1:8043'
.venv/Scripts/python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8043
```

Open [FinWise on port 8043](http://127.0.0.1:8043) and select **Explore live demo**. The evaluation command prints the classification scores and the two forecast backtests. It discards the temporary synthetic account when it finishes.

Run the checks from a second PowerShell terminal while the application is running:

```powershell
.venv/Scripts/python.exe -m alembic check
.venv/Scripts/python.exe -m pytest -q
npx.cmd playwright install chromium
$env:FINWISE_E2E_URL = 'http://127.0.0.1:8043'
npm.cmd run test:e2e
```

