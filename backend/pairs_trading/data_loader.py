from __future__ import annotations

from typing import Iterable

import pandas as pd
import yfinance as yf
from fastapi import HTTPException

from .config import DEFAULT_MAX_MISSING_RATIO


def _normalize_tickers(tickers: Iterable[str]) -> list[str]:
    cleaned: list[str] = []
    for ticker in tickers:
        value = str(ticker).strip().upper()
        if value and value not in cleaned:
            cleaned.append(value)
    if len(cleaned) < 2:
        raise HTTPException(status_code=400, detail="Provide at least two tickers.")
    return cleaned


def _extract_history_series(history: pd.DataFrame, field: str, ticker: str) -> pd.Series | None:
    if history is None or history.empty:
        return None

    extracted = None
    if isinstance(history.columns, pd.MultiIndex):
        level_zero = history.columns.get_level_values(0)
        level_one = history.columns.get_level_values(1)

        if field in level_zero and ticker in level_one:
            try:
                extracted = history[(field, ticker)]
            except Exception:
                extracted = None

        if extracted is None and field in level_zero:
            subset = history.xs(field, axis=1, level=0)
            if isinstance(subset, pd.Series):
                extracted = subset
            elif isinstance(subset, pd.DataFrame) and not subset.empty:
                extracted = subset.iloc[:, 0]
    else:
        if field in history.columns:
            extracted = history[field]

    if extracted is None:
        return None

    if isinstance(extracted, pd.DataFrame):
        if extracted.empty:
            return None
        extracted = extracted.iloc[:, 0]

    series = pd.to_numeric(extracted, errors="coerce")
    if not isinstance(series, pd.Series):
        return None
    series.index = pd.to_datetime(series.index).tz_localize(None)
    series.name = ticker
    return series


def load_price_data(
    tickers: Iterable[str],
    start_date: str,
    end_date: str,
    max_missing_ratio: float = DEFAULT_MAX_MISSING_RATIO,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    symbols = _normalize_tickers(tickers)
    closes: dict[str, pd.Series] = {}
    volumes: dict[str, pd.Series] = {}

    for ticker in symbols:
        history = yf.download(
            ticker,
            start=start_date,
            end=end_date,
            auto_adjust=False,
            progress=False,
            actions=False,
        )
        if history is None or history.empty:
            continue

        close_series = _extract_history_series(history, "Adj Close", ticker)
        if close_series is None:
            close_series = _extract_history_series(history, "Close", ticker)
        volume_series = _extract_history_series(history, "Volume", ticker)

        if close_series is None or volume_series is None:
            continue
        closes[ticker] = close_series
        volumes[ticker] = volume_series

    if len(closes) < 2:
        raise HTTPException(status_code=404, detail="Could not load enough tickers for backtesting.")

    price_df = pd.DataFrame(closes).sort_index()
    volume_df = pd.DataFrame(volumes).sort_index().reindex(price_df.index)

    if price_df.empty:
        raise HTTPException(status_code=404, detail="No price data found for the selected dates.")

    price_df = price_df.ffill(limit=1)
    missing_ratio = price_df.isna().mean()
    keep_columns = missing_ratio[missing_ratio <= max_missing_ratio].index.tolist()
    price_df = price_df[keep_columns].dropna(axis=0, how="any")
    volume_df = volume_df[keep_columns].fillna(0.0).reindex(price_df.index).fillna(0.0)

    if price_df.shape[1] < 2 or price_df.empty:
        raise HTTPException(
            status_code=400,
            detail="Too many missing values after cleaning; fewer than two usable tickers remain.",
        )

    return price_df.astype(float), volume_df.astype(float)
