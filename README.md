# Ganga River Trading

Ganga River Trading is a research-oriented pairs trading platform built to study market-neutral mean reversion strategies through interactive single-pair analysis and multi-pair walk-forward validation. The project combines a React dashboard with a FastAPI backend and a modular quantitative research engine for pair selection, hedge estimation, spread construction, signal generation, backtesting, and portfolio aggregation.

This repository is not just a charting UI. It implements a full research loop:

1. fetch or ingest price data,
2. validate and clean the sample,
3. test cointegration,
4. estimate the hedge ratio,
5. construct the spread and z-score,
6. generate mean-reversion signals,
7. simulate trading with costs,
8. evaluate diagnostics and trade logs,
9. scale from one pair to a universe with walk-forward validation.

## What The Project Does

The system supports two related but distinct workflows:

### 1. Single-Pair Interactive Analysis

This path is designed for fast exploration and diagnostics.

- Load a pair from CSV or Yahoo Finance.
- Run a cointegration test.
- Estimate an OLS hedge ratio.
- Build the spread.
- Convert the spread into either a static or rolling z-score.
- Trade mean reversion using entry, exit, and stop thresholds.
- Inspect PnL, drawdown, Sharpe, trade logs, and signal markers.

### 2. Multi-Pair Walk-Forward Research

This path is more rigorous and more useful for strategy validation.

- Scan a ticker universe.
- Filter candidate pairs by correlation, liquidity, cointegration, half-life, and beta stability.
- Split the data into train and test windows.
- Tune thresholds in-sample.
- Run out-of-sample pair backtests.
- Allocate capital across multiple pairs.
- Aggregate a portfolio equity curve and portfolio-level statistics.

The single-pair route is exploratory. The multi-pair walk-forward engine is the more research-grade component.

## Why Pairs Trading

Pairs trading tries to profit from relative mispricing between two assets that move together over time. Instead of forecasting absolute direction, the system studies whether the residual relationship between two assets tends to revert toward a long-run equilibrium.

The central idea is:

- if two assets are economically related,
- and their residual spread is statistically mean reverting,
- then deviations from equilibrium may create long/short opportunities.

This repository implements that idea with explicit statistical checks rather than relying on visual intuition alone.

## Quantitative And Statistical Foundation

### 1. Hedge Ratio Estimation

For a pair of price series \(A_t\) and \(B_t\), the platform estimates:

```text
A_t = alpha + beta * B_t + epsilon_t
```

where:

- `alpha` is the intercept,
- `beta` is the hedge ratio,
- `epsilon_t` is the residual.

In the current system:

- the default hedge estimator is OLS,
- the multi-pair engine also supports a Kalman-style hedge ratio path if `pykalman` is installed,
- if Kalman support is unavailable, the implementation gracefully falls back to OLS.

### 2. Spread Construction

Once `alpha` and `beta` are estimated, the spread is defined as:

```text
spread_t = A_t - (alpha + beta * B_t)
```

This spread is the object being traded, not the raw prices.

### 3. Cointegration Testing

The backend uses the Engle-Granger cointegration test from `statsmodels.tsa.stattools.coint`.

Interpretation:

- a lower p-value suggests stronger evidence that the residual relationship is stationary,
- a higher p-value suggests the pair may only be correlated, not truly cointegrated.

Important note:

- cointegration is sample-window dependent,
- a pair can look good in one period and weak in another,
- this is why the project includes walk-forward validation instead of relying on one full-sample test.

### 4. Z-Score Normalization

The spread is normalized into a z-score:

```text
z_t = (spread_t - mu_t) / sigma_t
```

where:

- `mu_t` is either the full-sample mean or rolling mean,
- `sigma_t` is either the full-sample standard deviation or rolling standard deviation.

The UI supports:

- static z-score mode,
- rolling z-score mode.

The multi-pair engine lags rolling z-score and signal generation to reduce look-ahead risk in walk-forward research.

### 5. Mean Reversion Trading Rules

The signal engine follows threshold-based residual trading:

- enter short spread when `z_t > entry_z`,
- enter long spread when `z_t < -entry_z`,
- exit when `|z_t| < exit_z`,
- stop out when `|z_t| > stop_z`.

This is a disciplined mean-reversion engine, not a discretionary or pattern-based system.

### 6. Half-Life Of Mean Reversion

The multi-pair selector estimates half-life using the residual dynamics:

```text
delta(spread_t) = lambda * spread_(t-1) + eta_t
half_life = -ln(2) / lambda
```

for negative `lambda`.

Why half-life matters:

- it filters out relationships that revert too slowly to be practical,
- it helps determine the rolling lookback used in the signal engine,
- it adds economic interpretability to the spread behavior.

### 7. Beta Stability

A pair may look attractive in aggregate but still be unstable. The project measures beta stability by splitting the sample into segments, re-estimating beta across segments, and penalizing large relative variation.

This helps reject pairs whose hedge relationship is fragile.

### 8. Portfolio Allocation

The multi-pair engine supports:

- equal capital allocation,
- inverse-volatility style allocation.

For volatility allocation:

```text
w_i proportional to 1 / sigma_i
```

where `sigma_i` is the pair-level spread volatility estimate.

### 9. Performance Metrics

The project computes a range of diagnostics:

- final equity,
- final PnL,
- total return,
- CAGR,
- annualized volatility,
- Sharpe ratio,
- max drawdown,
- trade count,
- win rate,
- average trade PnL,
- profit factor for the single-pair path.

Sharpe is annualized using a 252-trading-day convention.

## End-To-End Research Pipeline

The system pipeline is:

### A. Data Ingestion

- CSV input with `Date`, `A`, and `B` columns for single-pair analysis.
- Yahoo Finance input for single-pair analysis.
- Universe download through Yahoo Finance for multi-pair walk-forward research.

### B. Data Validation And Cleaning

- normalize tickers,
- coerce numeric data,
- parse dates,
- drop invalid rows,
- remove duplicate ticker noise,
- reject samples with too few observations,
- forward fill a small amount of missing price data in universe mode,
- remove tickers with too much missingness.

### C. Pair Formation

In universe mode, candidate pairs are created from ticker combinations and filtered by:

- minimum sample length,
- minimum average traded volume,
- minimum correlation,
- maximum cointegration p-value,
- half-life bounds,
- beta stability sanity.

### D. Model Fitting

- estimate `alpha` and `beta`,
- build training spread,
- estimate half-life,
- derive signal lookback.

### E. In-Sample Tuning

If threshold optimization is enabled, the walk-forward engine searches entry and exit combinations over a grid:

- entry grid: `1.5, 2.0, 2.5, 3.0`
- exit grid: `0.5, 1.0, 1.5`

and keeps the best training Sharpe subject to valid entry/exit ordering.

### F. Out-Of-Sample Backtest

For each selected pair in each walk-forward test window:

- compute test spread,
- compute lagged z-score,
- generate signals,
- simulate long/short spread positions,
- include cost and slippage,
- produce an equity curve and trade list.

### G. Portfolio Aggregation

Per-window pair equities are aggregated into a portfolio series. The engine then reports:

- portfolio equity,
- portfolio metrics,
- per-pair summaries,
- candidate pair snapshots,
- selected walk-forward windows,
- combined trade logs,
- universe coverage metadata.

## Software Stack

### Frontend

- React 18
- Vite 8
- Recharts
- PapaParse
- Lucide React

### Backend

- FastAPI
- Uvicorn
- NumPy
- pandas
- statsmodels
- yfinance
- optional `pykalman` for Kalman hedge estimation fallback logic

### Tooling

- ESLint
- Vite build pipeline

## Architecture

The repository is organized around clear boundaries between UI, API orchestration, and quantitative modules.

```text
.
├── backend/
│   ├── main.py
│   └── pairs_trading/
│       ├── backtester.py
│       ├── config.py
│       ├── data_loader.py
│       ├── hedge.py
│       ├── metrics.py
│       ├── pair_selection.py
│       ├── portfolio.py
│       ├── signal.py
│       └── validation.py
├── src/
│   ├── App.jsx
│   ├── App.css
│   ├── index.css
│   └── main.jsx
├── main.py
├── package.json
└── index.html
```

### Backend Responsibilities

- `backend/main.py`
  API layer, request validation, single-pair orchestration, walk-forward endpoint wiring.

- `backend/pairs_trading/data_loader.py`
  Yahoo Finance universe loading, ticker normalization, adjusted close and volume extraction, missing-data filtering.

- `backend/pairs_trading/hedge.py`
  OLS and optional Kalman hedge estimation.

- `backend/pairs_trading/pair_selection.py`
  candidate generation, correlation filter, cointegration filter, half-life estimation, beta stability scoring.

- `backend/pairs_trading/signal.py`
  z-score computation and threshold-based signal logic.

- `backend/pairs_trading/backtester.py`
  long/short spread execution simulation with transaction costs and slippage.

- `backend/pairs_trading/portfolio.py`
  capital allocation rules.

- `backend/pairs_trading/metrics.py`
  portfolio and equity-curve performance metrics.

- `backend/pairs_trading/validation.py`
  walk-forward training/testing orchestration and out-of-sample research loop.

### Frontend Responsibilities

The UI is a single React application that presents the full research workflow:

- Overview
- Upload Data
- Analysis
- Backtest
- Trade Logs

It provides:

- CSV upload,
- Yahoo Finance pair loading,
- strategy parameter control,
- pair health heuristics,
- spread and z-score charts,
- price overlays rebased to 100,
- PnL curves,
- walk-forward configuration,
- portfolio diagnostics,
- candidate pair tables,
- per-pair summary tables,
- sortable trade logs.

## API Surface

### `GET /`

Health check endpoint.

### `GET /fetch-data`

Fetches a single pair from Yahoo Finance and returns rows in:

```json
{ "Date": "...", "A": ..., "B": ... }
```

Parameters:

- `ticker1`
- `ticker2`
- `period`
- `interval`

### `POST /analyze`

Runs single-pair cointegration and backtest analysis.

Key parameters:

- `entry_threshold`
- `exit_threshold`
- `stop_loss`
- `rolling_window`
- `transaction_cost_per_trade`

### `GET /walk-forward`

Runs the multi-pair universe scan and walk-forward engine.

Key parameters:

- `tickers`
- `start_date`
- `end_date`
- `train_window`
- `test_window`
- `step_window`
- `corr_threshold`
- `pvalue_threshold`
- `half_life_min`
- `half_life_max`
- `min_avg_volume`
- `init_capital`
- `cost_bp`
- `slippage_bp`
- `max_pairs`
- `hedge_method`
- `allocation_mode`
- `entry_z`
- `exit_z`
- `stop_z`
- `optimize_thresholds`

## Default Research Configuration

Some important defaults currently encoded in the application:

- single-pair Yahoo period defaults to `5y`
- single-pair z-score threshold defaults to `1.0` in the UI
- multi-pair train window defaults to `252` days
- multi-pair test window defaults to `63` days
- multi-pair step window defaults to `63` days
- correlation threshold defaults to `0.8`
- cointegration p-value cap defaults to `0.10`
- half-life bounds default to `[5, 500]`
- minimum average volume defaults to `100000`
- initial capital defaults to `100000`
- cost defaults to `5 bp`
- slippage defaults to `1 bp`
- max concurrent candidate pairs defaults to `5`

These defaults are intentionally research-friendly, not execution-final.

## How To Run The Project

### Backend

Create a Python environment and install the backend dependencies:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install fastapi uvicorn numpy pandas statsmodels yfinance
```

Optional for Kalman hedge estimation:

```bash
pip install pykalman
```

Start the backend:

```bash
python3 main.py
```

The API runs on:

```text
http://127.0.0.1:8000
```

### Frontend

Install frontend dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

The frontend runs on:

```text
http://127.0.0.1:5173
```

### Production Build

```bash
npm run build
```

## Expected CSV Format

Single-pair CSV upload expects:

```csv
Date,A,B
2024-01-01,100.25,98.75
2024-01-02,101.10,99.02
...
```

Requirements:

- `Date` must be parseable,
- `A` and `B` must be numeric,
- at least 30 valid rows are required for single-pair analysis.

## Software Engineering Principles Used

This project does use solid SWE ideas, but it is important to state them precisely rather than oversell them.

### 1. Separation Of Concerns

The quant engine is decomposed into modules for:

- loading,
- hedging,
- pair selection,
- signal generation,
- backtesting,
- portfolio allocation,
- metrics,
- validation.

This keeps business logic out of the UI and prevents the backend from collapsing into one large script.

### 2. API-First Boundary

The frontend does not directly implement trading math. It talks to backend endpoints and renders outputs. That keeps:

- the math centralized,
- the UI replaceable,
- the engine reusable for future clients or automation.

### 3. Parameterization Over Hidden Magic

Most important research parameters are exposed:

- thresholds,
- windows,
- liquidity filters,
- cost assumptions,
- allocation mode,
- optimization toggle,
- hedge method.

This is a strong research engineering decision because it turns assumptions into explicit controls.

### 4. Defensive Validation

The backend fails fast on bad inputs:

- missing CSV columns,
- insufficient observations,
- non-varying series,
- invalid threshold ordering,
- invalid window ranges,
- insufficient usable tickers after cleaning.

That is basic but important engineering hygiene.

### 5. Reusable Quant Components

The multi-pair engine is built from composable steps rather than monolithic code. That means it is easier to:

- swap a hedge estimator,
- add new filters,
- extend metrics,
- modify allocation logic,
- introduce new execution assumptions.

### 6. Research Rigor Through Walk-Forward Structure

The project does not stop at in-sample backtests. The walk-forward engine explicitly separates:

- training,
- threshold selection,
- test-period evaluation.

This is one of the most important quantitative engineering choices in the repository.

### 7. Friction-Aware Backtesting

The backtester includes:

- transaction costs,
- slippage,
- holding periods,
- trade-level PnL,
- equity-curve evaluation.

That is much better than a frictionless toy example.

### 8. Graceful Degradation

Kalman hedging is optional. If the extra dependency is missing, the engine falls back to OLS instead of crashing. That is a pragmatic software design choice.

### 9. Interpretability

The system surfaces:

- p-values,
- beta,
- alpha,
- spread,
- z-score,
- trade logs,
- candidate pairs,
- window summaries,
- portfolio diagnostics.

This is useful because quantitative systems should not behave like black boxes during research.

### 10. Honest Current Boundaries

The repository is organized like a serious research project, but it is not yet a fully productionized trading platform.

## Current Limitations

Being direct:

- there is no automated test suite in the repository yet,
- there is no database or persistent storage layer,
- there is no authentication or user management,
- there is no broker integration or live execution adapter,
- there is no caching layer for repeated market data downloads,
- there is no task queue for long-running scans,
- there is no CI/CD pipeline defined in the repo,
- the single-pair path is more exploratory than execution-grade,
- the UI health score is heuristic and explanatory, not the trading signal itself.

These are not flaws to hide. They are simply the current scope of the project.

## What Makes The Project Useful Anyway

Even with those boundaries, the repository is valuable because it already demonstrates:

- a complete research workflow,
- a modular quant backend,
- interpretable statistical analysis,
- walk-forward validation,
- portfolio aggregation,
- cost-aware backtesting,
- an interface that makes the research process visible instead of opaque.

## Good Next Steps

If this project continues, the most meaningful next upgrades would be:

1. add automated unit and integration tests,
2. introduce a `requirements.txt` or `pyproject.toml`,
3. add caching for market data,
4. add persistent experiment storage,
5. separate frontend components into smaller files,
6. add richer execution assumptions such as borrow fees and partial fills,
7. add regime filters and structural break detection,
8. add notebooks or reproducible experiment reports,
9. add Docker support,
10. add CI for lint, build, and backend validation.

## Research Framing

This repository is best understood as:

- a quant research platform,
- a strategy prototyping environment,
- a teaching/demo system for statistical arbitrage structure,
- a modular foundation for future extension.

It should not yet be framed as a live, institutional-grade execution stack.

## Disclaimer

This project is for research, education, and prototyping. It is not financial advice, and it is not a guarantee that any pair, signal, or backtest result will perform in live markets.
