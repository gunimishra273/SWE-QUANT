from __future__ import annotations

import pandas as pd

from .metrics import compute_metrics


def run_pair_backtest(
    prices: pd.DataFrame,
    signals: pd.Series,
    beta: float,
    allocation: float,
    cost_bp: float,
    slippage_bp: float,
    pair_name: str,
) -> dict:
    aligned = prices.join(signals.rename("signal"), how="inner").dropna().copy()
    if aligned.empty:
        empty_equity = pd.Series(dtype=float)
        return {
            "pair": pair_name,
            "equity": empty_equity,
            "trades": [],
            "metrics": compute_metrics(empty_equity, []),
            "daily": [],
        }

    cost_rate = (float(cost_bp) + float(slippage_bp)) / 10_000.0
    cash = float(allocation)
    units_x = 0.0
    units_y = 0.0
    prev_signal = 0.0
    open_trade: dict | None = None
    trades: list[dict] = []
    equity_points: list[float] = []
    daily_rows: list[dict] = []

    for index, row in aligned.iterrows():
        signal = float(row["signal"])
        x_price = float(row.iloc[0])
        y_price = float(row.iloc[1])

        if signal != prev_signal:
            target_units_y = 0.0
            target_units_x = 0.0
            if signal != 0:
                denom = abs(y_price) + abs(beta) * abs(x_price)
                scale = 0.0 if denom == 0 else allocation / denom
                target_units_y = -signal * scale
                target_units_x = signal * beta * scale

            trade_y = target_units_y - units_y
            trade_x = target_units_x - units_x
            turnover = abs(trade_y) * y_price + abs(trade_x) * x_price
            fee = turnover * cost_rate
            cash -= fee
            units_y = target_units_y
            units_x = target_units_x

            if signal != 0 and open_trade is None:
                open_trade = {
                    "entry_date": index.strftime("%Y-%m-%d"),
                    "entry_equity": cash + (units_y * y_price) + (units_x * x_price),
                    "side": "Short Spread" if signal > 0 else "Long Spread",
                }
            elif signal == 0 and open_trade is not None:
                exit_equity = cash + (units_y * y_price) + (units_x * x_price)
                trades.append(
                    {
                        "pair": pair_name,
                        "entry_date": open_trade["entry_date"],
                        "exit_date": index.strftime("%Y-%m-%d"),
                        "side": open_trade["side"],
                        "trade_pnl": round(exit_equity - float(open_trade["entry_equity"]), 6),
                        "holding_period": max((pd.Timestamp(index) - pd.Timestamp(open_trade["entry_date"])).days, 1),
                    }
                )
                open_trade = None

        equity = cash + (units_y * y_price) + (units_x * x_price)
        equity_points.append(equity)
        daily_rows.append(
            {
                "Date": index.strftime("%Y-%m-%d"),
                "equity": round(equity, 6),
                "signal": int(signal),
                "price_x": round(x_price, 6),
                "price_y": round(y_price, 6),
            }
        )
        prev_signal = signal

    if open_trade is not None and equity_points:
        trades.append(
            {
                "pair": pair_name,
                "entry_date": open_trade["entry_date"],
                "exit_date": aligned.index[-1].strftime("%Y-%m-%d"),
                "side": open_trade["side"],
                "trade_pnl": round(equity_points[-1] - float(open_trade["entry_equity"]), 6),
                "holding_period": max((aligned.index[-1] - pd.Timestamp(open_trade["entry_date"])).days, 1),
            }
        )

    equity_series = pd.Series(equity_points, index=aligned.index, dtype=float)
    return {
        "pair": pair_name,
        "equity": equity_series,
        "trades": trades,
        "metrics": compute_metrics(equity_series, trades),
        "daily": daily_rows,
    }
