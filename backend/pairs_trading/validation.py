from __future__ import annotations

from dataclasses import dataclass

import pandas as pd
from fastapi import HTTPException

from .backtester import run_pair_backtest
from .config import (
    DEFAULT_ENTRY_GRID,
    DEFAULT_EXIT_GRID,
    DEFAULT_LOOKBACK_MAX,
    DEFAULT_LOOKBACK_MIN,
)
from .data_loader import load_price_data
from .hedge import estimate_hedge_ratio, estimate_ols_params
from .metrics import compute_metrics
from .pair_selection import compute_half_life, find_candidate_pairs
from .portfolio import allocate_positions
from .signal import compute_zscore, generate_signals


@dataclass
class WalkForwardParams:
    tickers: list[str]
    start_date: str
    end_date: str
    train_window: int
    test_window: int
    step_window: int
    corr_threshold: float
    pvalue_threshold: float
    half_life_min: float
    half_life_max: float
    min_avg_volume: float
    init_capital: float
    cost_bp: float
    slippage_bp: float
    max_pairs: int
    hedge_method: str
    allocation_mode: str
    entry_z: float
    exit_z: float
    stop_z: float
    optimize_thresholds: bool


def _lookback_from_half_life(half_life: float) -> int:
    if not pd.notna(half_life) or half_life <= 0:
        return DEFAULT_LOOKBACK_MIN
    return int(max(DEFAULT_LOOKBACK_MIN, min(DEFAULT_LOOKBACK_MAX, round(half_life * 2))))


def _prepare_pair_frame(prices: pd.DataFrame, left: str, right: str) -> pd.DataFrame:
    frame = prices[[left, right]].dropna().copy()
    frame.columns = ["X", "Y"]
    return frame


def _fit_pair_parameters(frame: pd.DataFrame, method: str) -> tuple[float, float]:
    method_name = str(method or "ols").lower()
    if method_name == "ols":
        return estimate_ols_params(frame["X"], frame["Y"])

    beta_series = estimate_hedge_ratio(frame["X"], frame["Y"], method_name)
    beta = float(beta_series.iloc[-1])
    alpha = float((frame["Y"] - beta * frame["X"]).mean())
    return alpha, beta


def _simulate_training_metrics(
    frame: pd.DataFrame,
    alpha: float,
    beta: float,
    lookback: int,
    entry_z: float,
    exit_z: float,
    stop_z: float,
    cost_bp: float,
    slippage_bp: float,
) -> dict:
    spread = frame["Y"] - (alpha + beta * frame["X"])
    zscore = compute_zscore(spread, lookback)
    signals = generate_signals(zscore, entry_z, exit_z, stop_z)
    result = run_pair_backtest(
        prices=frame,
        signals=signals,
        beta=beta,
        allocation=100_000.0,
        cost_bp=cost_bp,
        slippage_bp=slippage_bp,
        pair_name="train",
    )
    return result["metrics"]


def _choose_thresholds(
    frame: pd.DataFrame,
    alpha: float,
    beta: float,
    lookback: int,
    params: WalkForwardParams,
) -> tuple[float, float]:
    if not params.optimize_thresholds:
        return params.entry_z, params.exit_z

    best_entry = params.entry_z
    best_exit = params.exit_z
    best_sharpe = float("-inf")
    for entry_z in DEFAULT_ENTRY_GRID:
        for exit_z in DEFAULT_EXIT_GRID:
            if exit_z >= entry_z:
                continue
            metrics = _simulate_training_metrics(
                frame=frame,
                alpha=alpha,
                beta=beta,
                lookback=lookback,
                entry_z=float(entry_z),
                exit_z=float(exit_z),
                stop_z=params.stop_z,
                cost_bp=params.cost_bp,
                slippage_bp=params.slippage_bp,
            )
            sharpe = float(metrics.get("sharpe", 0.0))
            if sharpe > best_sharpe:
                best_sharpe = sharpe
                best_entry = float(entry_z)
                best_exit = float(exit_z)
    return best_entry, best_exit


def run_walk_forward(params: WalkForwardParams) -> dict:
    prices, volumes = load_price_data(params.tickers, params.start_date, params.end_date)
    if len(prices) < params.train_window + params.test_window:
        raise HTTPException(
            status_code=400,
            detail="Not enough history for the requested train/test windows.",
        )

    capital = float(params.init_capital)
    portfolio_chunks: list[pd.Series] = []
    all_pair_rows: list[dict] = []
    all_trades: list[dict] = []
    windows: list[dict] = []
    candidate_pairs_snapshot: list[dict] = []

    start_idx = 0
    while start_idx + params.train_window + params.test_window <= len(prices):
        train_slice = slice(start_idx, start_idx + params.train_window)
        test_slice = slice(
            start_idx + params.train_window,
            start_idx + params.train_window + params.test_window,
        )
        train_prices = prices.iloc[train_slice]
        test_prices = prices.iloc[test_slice]
        train_volumes = volumes.reindex(train_prices.index).fillna(0.0)

        candidates = find_candidate_pairs(
            prices=train_prices,
            volumes=train_volumes,
            corr_thresh=params.corr_threshold,
            pval_thresh=params.pvalue_threshold,
            hl_bounds=(params.half_life_min, params.half_life_max),
            min_avg_volume=params.min_avg_volume,
            max_pairs=params.max_pairs,
        )
        if not candidate_pairs_snapshot and candidates:
            candidate_pairs_snapshot = candidates

        pair_stats: list[dict] = []
        fitted_pairs: list[dict] = []
        for candidate in candidates:
            left, right = candidate["pair"]
            train_frame = _prepare_pair_frame(train_prices, left, right)
            test_frame = _prepare_pair_frame(test_prices, left, right)
            if train_frame.empty or test_frame.empty:
                continue

            try:
                alpha, beta = _fit_pair_parameters(train_frame, params.hedge_method)
                spread_train = train_frame["Y"] - (alpha + beta * train_frame["X"])
                half_life = compute_half_life(spread_train)
                lookback = _lookback_from_half_life(half_life)
                entry_z, exit_z = _choose_thresholds(train_frame, alpha, beta, lookback, params)
                pair_name = f"{left} / {right}"
            except Exception:
                continue

            pair_stats.append(
                {
                    "pair_name": pair_name,
                    "volatility": float(
                        spread_train.pct_change()
                        .replace([float("inf"), float("-inf")], 0.0)
                        .std(ddof=0)
                        or 0.0
                    ),
                }
            )
            fitted_pairs.append(
                {
                    "candidate": candidate,
                    "left": left,
                    "right": right,
                    "pair_name": pair_name,
                    "alpha": alpha,
                    "beta": beta,
                    "lookback": lookback,
                    "entry_z": entry_z,
                    "exit_z": exit_z,
                    "test_frame": test_frame,
                }
            )

        if not fitted_pairs:
            start_idx += params.step_window
            continue

        allocations = allocate_positions(pair_stats, capital, params.allocation_mode)
        pair_equities: list[pd.Series] = []
        window_pairs: list[str] = []
        for pair_details in fitted_pairs:
            test_frame = pair_details["test_frame"]
            try:
                spread_test = test_frame["Y"] - (
                    pair_details["alpha"] + pair_details["beta"] * test_frame["X"]
                )
                zscore_test = compute_zscore(spread_test, pair_details["lookback"])
                signals_test = generate_signals(
                    zscore_test,
                    pair_details["entry_z"],
                    pair_details["exit_z"],
                    params.stop_z,
                )
                result = run_pair_backtest(
                    prices=test_frame,
                    signals=signals_test,
                    beta=pair_details["beta"],
                    allocation=allocations.get(pair_details["pair_name"], 0.0),
                    cost_bp=params.cost_bp,
                    slippage_bp=params.slippage_bp,
                    pair_name=pair_details["pair_name"],
                )
            except Exception:
                continue
            if result["equity"].empty:
                continue

            pair_equities.append(result["equity"])
            window_pairs.append(pair_details["pair_name"])
            all_trades.extend(result["trades"])
            pair_metrics = dict(result["metrics"])
            pair_metrics.update(
                {
                    "pair": pair_details["pair_name"],
                    "alpha": round(float(pair_details["alpha"]), 6),
                    "beta": round(float(pair_details["beta"]), 6),
                    "entry_z": round(float(pair_details["entry_z"]), 4),
                    "exit_z": round(float(pair_details["exit_z"]), 4),
                    "lookback": int(pair_details["lookback"]),
                    "corr": pair_details["candidate"]["corr"],
                    "pvalue": pair_details["candidate"]["pvalue"],
                    "half_life": pair_details["candidate"]["half_life"],
                    "score": pair_details["candidate"]["score"],
                }
            )
            all_pair_rows.append(pair_metrics)

        if not pair_equities:
            start_idx += params.step_window
            continue

        window_equity = pd.concat(pair_equities, axis=1).ffill().sum(axis=1)
        portfolio_chunks.append(window_equity)
        capital = float(window_equity.iloc[-1])
        windows.append(
            {
                "train_start": train_prices.index[0].strftime("%Y-%m-%d"),
                "train_end": train_prices.index[-1].strftime("%Y-%m-%d"),
                "test_start": test_prices.index[0].strftime("%Y-%m-%d"),
                "test_end": test_prices.index[-1].strftime("%Y-%m-%d"),
                "pairs": window_pairs,
                "ending_equity": round(capital, 6),
            }
        )
        start_idx += params.step_window

    if not portfolio_chunks:
        raise HTTPException(
            status_code=400,
            detail="No candidate pairs passed the filters across the walk-forward windows.",
        )

    portfolio_equity = pd.concat(portfolio_chunks).groupby(level=0).last().sort_index()
    portfolio_metrics = compute_metrics(portfolio_equity, all_trades)
    portfolio_daily = [
        {"Date": index.strftime("%Y-%m-%d"), "equity": round(float(value), 6)}
        for index, value in portfolio_equity.items()
    ]

    return {
        "portfolio_metrics": portfolio_metrics,
        "portfolio_equity": portfolio_daily,
        "pair_summaries": all_pair_rows,
        "candidate_pairs": candidate_pairs_snapshot,
        "trades": all_trades,
        "windows": windows,
        "data_coverage": {
            "start": prices.index[0].strftime("%Y-%m-%d"),
            "end": prices.index[-1].strftime("%Y-%m-%d"),
            "tickers": list(prices.columns),
            "rows": int(len(prices)),
        },
    }
