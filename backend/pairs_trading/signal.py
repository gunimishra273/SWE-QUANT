from __future__ import annotations

import numpy as np
import pandas as pd


def compute_zscore(spread: pd.Series, window: int) -> pd.Series:
    sample = pd.to_numeric(spread, errors="coerce")
    lookback = max(5, int(window))
    mean = sample.rolling(window=lookback, min_periods=lookback).mean()
    std = sample.rolling(window=lookback, min_periods=lookback).std(ddof=0).replace(0, np.nan)
    zscore = (sample - mean) / std
    return zscore.shift(1)


def generate_signals(zscore: pd.Series, entry_z: float, exit_z: float, stop_z: float) -> pd.Series:
    position = 0
    signals: list[int] = []

    for value in zscore.fillna(0.0):
        z_value = float(value)
        if position == 0:
            if z_value > entry_z:
                position = 1
            elif z_value < -entry_z:
                position = -1
        else:
            if abs(z_value) < exit_z or abs(z_value) > stop_z:
                position = 0
        signals.append(position)

    return pd.Series(signals, index=zscore.index, dtype=float).shift(1).fillna(0.0)
