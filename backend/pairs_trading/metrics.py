from __future__ import annotations

from typing import Optional

import numpy as np
import pandas as pd


def compute_metrics(equity: pd.Series, trades: Optional[list[dict]] = None) -> dict:
    curve = pd.to_numeric(equity, errors="coerce").dropna()
    if curve.empty:
        return {
            "final_equity": 0.0,
            "final_pnl": 0.0,
            "total_return": 0.0,
            "cagr": 0.0,
            "annualized_volatility": 0.0,
            "sharpe": 0.0,
            "max_drawdown": 0.0,
            "trade_count": 0,
            "win_rate": 0.0,
            "avg_trade_pnl": 0.0,
        }

    start_value = float(curve.iloc[0])
    final_value = float(curve.iloc[-1])
    total_return = 0.0 if start_value == 0 else (final_value / start_value) - 1.0

    daily_returns = curve.pct_change().replace([np.inf, -np.inf], np.nan).dropna()
    if len(curve) > 1:
        years = max(len(curve) / 252.0, 1 / 252.0)
        cagr = (final_value / start_value) ** (1 / years) - 1 if start_value > 0 and final_value > 0 else 0.0
    else:
        cagr = 0.0

    annualized_volatility = float(daily_returns.std(ddof=0) * np.sqrt(252)) if not daily_returns.empty else 0.0
    sharpe = 0.0
    if not daily_returns.empty:
        std = float(daily_returns.std(ddof=0))
        sharpe = 0.0 if std == 0 else float((daily_returns.mean() / std) * np.sqrt(252))

    running_peak = curve.cummax()
    drawdown = (curve / running_peak) - 1.0
    max_drawdown = float(drawdown.min()) if not drawdown.empty else 0.0

    trade_rows = trades or []
    trade_pnls = np.array([float(row.get("trade_pnl", 0.0)) for row in trade_rows], dtype=float)
    trade_count = int(len(trade_rows))
    win_rate = float((trade_pnls > 0).sum() / trade_count) if trade_count else 0.0
    avg_trade_pnl = float(trade_pnls.mean()) if trade_count else 0.0

    return {
        "final_equity": round(final_value, 6),
        "final_pnl": round(final_value - start_value, 6),
        "total_return": round(float(total_return), 6),
        "cagr": round(float(cagr), 6),
        "annualized_volatility": round(float(annualized_volatility), 6),
        "sharpe": round(float(sharpe), 6),
        "max_drawdown": round(float(max_drawdown), 6),
        "trade_count": trade_count,
        "win_rate": round(float(win_rate), 6),
        "avg_trade_pnl": round(float(avg_trade_pnl), 6),
    }
