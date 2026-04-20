from typing import Annotated, Dict, List, Optional
import numpy as np
import pandas as pd
import statsmodels.api as sm
import yfinance as yf
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from statsmodels.tsa.stattools import coint

from backend.pairs_trading.config import (
    DEFAULT_CORR_THRESHOLD,
    DEFAULT_COST_BP,
    DEFAULT_ENTRY_Z,
    DEFAULT_HALF_LIFE_MAX,
    DEFAULT_HALF_LIFE_MIN,
    DEFAULT_INIT_CAPITAL,
    DEFAULT_MAX_PAIRS,
    DEFAULT_MIN_AVG_VOLUME,
    DEFAULT_PVALUE_THRESHOLD,
    DEFAULT_SLIPPAGE_BP,
    DEFAULT_STEP_WINDOW,
    DEFAULT_STOP_Z,
    DEFAULT_TEST_WINDOW,
    DEFAULT_TRAIN_WINDOW,
)
from backend.pairs_trading.validation import WalkForwardParams, run_walk_forward

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


DEFAULT_ENTRY_THRESHOLD = 2.0
DEFAULT_EXIT_THRESHOLD = 0.5
DEFAULT_STOP_LOSS = 3.0
DEFAULT_ROLLING_WINDOW = 20
DEFAULT_TRANSACTION_COST = 0.001
MIN_OBSERVATIONS = 30


@app.get("/")
def home():
    return {"msg": "Backend working"}


def _get_close_series(ticker: str, period: str, interval: str) -> pd.Series:
    hist = yf.Ticker(ticker).history(
        period=period,
        interval=interval,
        auto_adjust=False,
    )

    if hist is None or hist.empty:
        raise HTTPException(status_code=404, detail=f"No data for {ticker}")

    if "Close" in hist.columns:
        series = hist["Close"].copy()
    elif "Adj Close" in hist.columns:
        series = hist["Adj Close"].copy()
    else:
        raise HTTPException(status_code=404, detail=f"No close data for {ticker}")

    series.name = ticker
    series.index = pd.to_datetime(series.index).tz_localize(None)
    return series


def _prepare_dataframe(data: List[Dict]) -> pd.DataFrame:
    if not data:
        raise HTTPException(status_code=400, detail="Request body must contain rows")

    df = pd.DataFrame(data)
    required_columns = {"Date", "A", "B"}
    missing_columns = required_columns.difference(df.columns)
    if missing_columns:
        missing = ", ".join(sorted(missing_columns))
        raise HTTPException(status_code=400, detail=f"Missing required columns: {missing}")

    df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
    df["A"] = pd.to_numeric(df["A"], errors="coerce")
    df["B"] = pd.to_numeric(df["B"], errors="coerce")
    df = df.dropna(subset=["Date", "A", "B"]).sort_values("Date").reset_index(drop=True)

    if len(df) < MIN_OBSERVATIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Not enough data. Need at least {MIN_OBSERVATIONS} valid rows.",
        )

    if df["B"].nunique() < 2:
        raise HTTPException(status_code=400, detail="Series B must have non-zero variance")

    return df


def _estimate_hedge_ratio(df: pd.DataFrame) -> tuple[float, float]:
    x = sm.add_constant(df["B"].to_numpy(dtype=float))
    y = df["A"].to_numpy(dtype=float)
    model = sm.OLS(y, x).fit()
    alpha, beta = model.params
    return float(alpha), float(beta)


def _compute_zscore(spread: pd.Series, rolling_window: Optional[int]) -> pd.Series:
    if rolling_window is None:
        mean = spread.mean()
        std = spread.std(ddof=0)
        if not np.isfinite(std) or std == 0:
            std = 1.0
        return (spread - mean) / std

    window = int(rolling_window)
    if window < 5:
        raise HTTPException(status_code=400, detail="rolling_window must be at least 5")
    if window > len(spread):
        raise HTTPException(
            status_code=400,
            detail="rolling_window cannot exceed the number of observations",
        )

    rolling_mean = spread.rolling(window=window, min_periods=window).mean()
    rolling_std = spread.rolling(window=window, min_periods=window).std(ddof=0)
    rolling_std = rolling_std.replace(0, np.nan)
    return (spread - rolling_mean) / rolling_std


def _finalize_trade(
    trades: List[Dict],
    open_trade: Dict,
    exit_date: str,
    exit_spread: float,
    cumulative_pnl: float,
    exit_index: int,
) -> None:
    trade_pnl = cumulative_pnl - open_trade["baseline_pnl"]
    trades.append(
        {
            "entry_date": open_trade["entry_date"],
            "exit_date": exit_date,
            "side": open_trade["side"],
            "entry_spread": round(open_trade["entry_spread"], 6),
            "exit_spread": round(exit_spread, 6),
            "trade_pnl": round(trade_pnl, 6),
            "holding_period": int(exit_index - open_trade["entry_index"]),
        }
    )


def _build_metrics(trades: List[Dict], pnl_series: pd.Series) -> Dict[str, Optional[float]]:
    final_pnl = float(pnl_series.iloc[-1]) if not pnl_series.empty else 0.0
    total_trades = len(trades)

    trade_pnls = np.array([trade["trade_pnl"] for trade in trades], dtype=float)
    wins = trade_pnls[trade_pnls > 0]
    losses = trade_pnls[trade_pnls < 0]

    if total_trades:
        win_rate = float((trade_pnls > 0).sum() / total_trades)
        avg_trade_pnl = float(trade_pnls.mean())
    else:
        win_rate = 0.0
        avg_trade_pnl = 0.0

    running_peak = pnl_series.cummax() if not pnl_series.empty else pd.Series(dtype=float)
    drawdown = pnl_series - running_peak if not pnl_series.empty else pd.Series(dtype=float)
    max_drawdown = float(drawdown.min()) if not drawdown.empty else 0.0

    pnl_changes = pnl_series.diff().dropna()
    if len(pnl_changes) > 1:
        mean_change = float(pnl_changes.mean())
        std_change = float(pnl_changes.std(ddof=0))
        sharpe = 0.0 if std_change == 0 else (mean_change / std_change) * np.sqrt(252)
    else:
        sharpe = 0.0

    gross_profit = float(wins.sum()) if wins.size else 0.0
    gross_loss = float(np.abs(losses.sum())) if losses.size else 0.0
    if gross_loss == 0:
        profit_factor: Optional[float] = None if gross_profit == 0 else float("inf")
    else:
        profit_factor = gross_profit / gross_loss

    return {
        "final_pnl": round(final_pnl, 6),
        "total_trades": total_trades,
        "win_rate": round(win_rate, 6),
        "avg_trade_pnl": round(avg_trade_pnl, 6),
        "max_drawdown": round(max_drawdown, 6),
        "sharpe": round(float(sharpe), 6),
        "profit_factor": None if profit_factor is None else round(profit_factor, 6),
    }


def _run_backtest(
    df: pd.DataFrame,
    entry_threshold: float,
    exit_threshold: float,
    stop_loss: float,
    transaction_cost_per_trade: float,
) -> tuple[pd.DataFrame, List[Dict], Dict[str, Optional[float]]]:
    position = 0
    cumulative_pnl = 0.0
    open_trade: Optional[Dict] = None
    signals: List[int] = []
    positions: List[int] = []
    pnls: List[float] = []
    trades: List[Dict] = []

    spreads = df["spread"].to_list()
    dates = df["Date"].dt.strftime("%Y-%m-%d").to_list()

    for index, row in df.iterrows():
        spread = float(row["spread"])
        z_value = row["z"]
        signal = 0

        if index > 0:
            spread_change = spread - float(spreads[index - 1])
            cumulative_pnl += position * spread_change

        if np.isfinite(z_value):
            if position == 0:
                if z_value < -entry_threshold:
                    position = 1
                    signal = 1
                    baseline_pnl = cumulative_pnl
                    cumulative_pnl -= transaction_cost_per_trade
                    open_trade = {
                        "entry_date": dates[index],
                        "entry_spread": spread,
                        "entry_index": index,
                        "side": "Long Spread",
                        "baseline_pnl": baseline_pnl,
                    }
                elif z_value > entry_threshold:
                    position = -1
                    signal = -1
                    baseline_pnl = cumulative_pnl
                    cumulative_pnl -= transaction_cost_per_trade
                    open_trade = {
                        "entry_date": dates[index],
                        "entry_spread": spread,
                        "entry_index": index,
                        "side": "Short Spread",
                        "baseline_pnl": baseline_pnl,
                    }
            else:
                should_stop = abs(z_value) > stop_loss
                should_exit = abs(z_value) < exit_threshold

                if should_stop or should_exit:
                    cumulative_pnl -= transaction_cost_per_trade
                    if open_trade is not None:
                        _finalize_trade(
                            trades=trades,
                            open_trade=open_trade,
                            exit_date=dates[index],
                            exit_spread=spread,
                            cumulative_pnl=cumulative_pnl,
                            exit_index=index,
                        )
                    position = 0
                    open_trade = None

        positions.append(position)
        signals.append(signal)
        pnls.append(round(cumulative_pnl, 6))

    if position != 0 and open_trade is not None:
        cumulative_pnl -= transaction_cost_per_trade
        _finalize_trade(
            trades=trades,
            open_trade=open_trade,
            exit_date=dates[-1],
            exit_spread=float(spreads[-1]),
            cumulative_pnl=cumulative_pnl,
            exit_index=len(df) - 1,
        )
        position = 0
        positions[-1] = 0
        pnls[-1] = round(cumulative_pnl, 6)

    df["position"] = positions
    df["signal"] = signals
    df["pnl"] = pnls

    metrics = _build_metrics(trades=trades, pnl_series=df["pnl"])
    return df, trades, metrics


@app.get("/fetch-data")
def fetch_data(
    ticker1: Annotated[str, Query(min_length=1)],
    ticker2: Annotated[str, Query(min_length=1)],
    period: Annotated[str, Query()] = "1y",
    interval: Annotated[str, Query()] = "1d",
):
    try:
        series_a = _get_close_series(ticker1, period, interval)
        series_b = _get_close_series(ticker2, period, interval)

        df = pd.concat([series_a, series_b], axis=1, join="inner").dropna()
        if df.empty:
            raise HTTPException(status_code=404, detail="No overlapping data for the selected pair")

        df.index.name = "Date"
        df = df.reset_index()
        df.columns = ["Date", "A", "B"]
        df["Date"] = pd.to_datetime(df["Date"]).dt.strftime("%Y-%m-%d")
        df["A"] = pd.to_numeric(df["A"], errors="coerce")
        df["B"] = pd.to_numeric(df["B"], errors="coerce")
        df = df.dropna()

        return {"success": True, "error": None, "data": df.to_dict(orient="records")}
    except HTTPException as exc:
        return {"success": False, "error": exc.detail, "data": []}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to fetch market data: {exc}") from exc


@app.post("/analyze")
def analyze(
    data: List[Dict],
    entry_threshold: Annotated[float, Query(gt=0)] = DEFAULT_ENTRY_THRESHOLD,
    exit_threshold: Annotated[float, Query(ge=0)] = DEFAULT_EXIT_THRESHOLD,
    stop_loss: Annotated[float, Query(gt=0)] = DEFAULT_STOP_LOSS,
    rolling_window: Annotated[Optional[int], Query()] = None,
    transaction_cost_per_trade: Annotated[float, Query(ge=0)] = DEFAULT_TRANSACTION_COST,
):
    if exit_threshold >= entry_threshold:
        raise HTTPException(
            status_code=400,
            detail="exit_threshold must be smaller than entry_threshold",
        )
    if stop_loss <= entry_threshold:
        raise HTTPException(
            status_code=400,
            detail="stop_loss must be larger than entry_threshold",
        )

    try:
        df = _prepare_dataframe(data)

        _, pvalue, _ = coint(df["A"], df["B"])
        alpha, beta = _estimate_hedge_ratio(df)

        df["spread"] = df["A"] - (alpha + beta * df["B"])
        df["z"] = _compute_zscore(df["spread"], rolling_window)

        df, trades, metrics = _run_backtest(
            df=df,
            entry_threshold=float(entry_threshold),
            exit_threshold=float(exit_threshold),
            stop_loss=float(stop_loss),
            transaction_cost_per_trade=float(transaction_cost_per_trade),
        )

        response_df = df.copy()
        response_df["Date"] = response_df["Date"].dt.strftime("%Y-%m-%d")
        response_df = response_df.replace({np.nan: None})

        return {
            "success": True,
            "error": None,
            "alpha": round(alpha, 6),
            "beta": round(beta, 6),
            "pvalue": round(float(pvalue), 6),
            "metrics": metrics,
            "trades": trades,
            "data": response_df.to_dict(orient="records"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Analysis failed: {exc}") from exc


@app.get("/walk-forward")
def walk_forward(
    tickers: Annotated[str, Query(min_length=3)],
    start_date: Annotated[str, Query()] = "2020-01-01",
    end_date: Annotated[str, Query()] = "2025-01-01",
    train_window: Annotated[int, Query(ge=60)] = DEFAULT_TRAIN_WINDOW,
    test_window: Annotated[int, Query(ge=20)] = DEFAULT_TEST_WINDOW,
    step_window: Annotated[int, Query(ge=20)] = DEFAULT_STEP_WINDOW,
    corr_threshold: Annotated[float, Query(ge=-1.0, le=1.0)] = DEFAULT_CORR_THRESHOLD,
    pvalue_threshold: Annotated[float, Query(gt=0.0, le=1.0)] = DEFAULT_PVALUE_THRESHOLD,
    half_life_min: Annotated[float, Query(gt=0.0)] = DEFAULT_HALF_LIFE_MIN,
    half_life_max: Annotated[float, Query(gt=0.0)] = DEFAULT_HALF_LIFE_MAX,
    min_avg_volume: Annotated[float, Query(ge=0.0)] = DEFAULT_MIN_AVG_VOLUME,
    init_capital: Annotated[float, Query(gt=0.0)] = DEFAULT_INIT_CAPITAL,
    cost_bp: Annotated[float, Query(ge=0.0)] = DEFAULT_COST_BP,
    slippage_bp: Annotated[float, Query(ge=0.0)] = DEFAULT_SLIPPAGE_BP,
    max_pairs: Annotated[int, Query(ge=1, le=20)] = DEFAULT_MAX_PAIRS,
    hedge_method: Annotated[str, Query()] = "ols",
    allocation_mode: Annotated[str, Query()] = "equal",
    entry_z: Annotated[float, Query(gt=0.0)] = DEFAULT_ENTRY_Z,
    exit_z: Annotated[float, Query(ge=0.0)] = DEFAULT_EXIT_THRESHOLD,
    stop_z: Annotated[float, Query(gt=0.0)] = DEFAULT_STOP_Z,
    optimize_thresholds: Annotated[bool, Query()] = True,
):
    parsed_tickers = [part.strip().upper() for part in tickers.split(",") if part.strip()]
    if len(parsed_tickers) < 2:
        raise HTTPException(status_code=400, detail="Provide at least two comma-separated tickers.")
    if exit_z >= entry_z:
        raise HTTPException(status_code=400, detail="exit_z must be smaller than entry_z.")
    if half_life_max <= half_life_min:
        raise HTTPException(status_code=400, detail="half_life_max must be larger than half_life_min.")

    params = WalkForwardParams(
        tickers=parsed_tickers,
        start_date=start_date,
        end_date=end_date,
        train_window=train_window,
        test_window=test_window,
        step_window=step_window,
        corr_threshold=corr_threshold,
        pvalue_threshold=pvalue_threshold,
        half_life_min=half_life_min,
        half_life_max=half_life_max,
        min_avg_volume=min_avg_volume,
        init_capital=init_capital,
        cost_bp=cost_bp,
        slippage_bp=slippage_bp,
        max_pairs=max_pairs,
        hedge_method=hedge_method,
        allocation_mode=allocation_mode,
        entry_z=entry_z,
        exit_z=exit_z,
        stop_z=stop_z,
        optimize_thresholds=optimize_thresholds,
    )

    try:
        result = run_walk_forward(params)
        return {"success": True, "error": None, **result}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Walk-forward failed: {exc}") from exc
