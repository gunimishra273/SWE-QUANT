from __future__ import annotations

from itertools import combinations

import numpy as np
import pandas as pd
from statsmodels.tsa.stattools import coint

from .hedge import estimate_ols_params


def compute_half_life(spread: pd.Series) -> float:
    clean = pd.to_numeric(spread, errors="coerce").dropna()
    if len(clean) < 20:
        return float("inf")
    lagged = clean.shift(1).dropna()
    delta = clean.diff().dropna()
    joined = pd.concat([lagged, delta], axis=1).dropna()
    if joined.empty:
        return float("inf")
    try:
        beta = np.polyfit(
            joined.iloc[:, 0].to_numpy(dtype=float),
            joined.iloc[:, 1].to_numpy(dtype=float),
            1,
        )[0]
    except Exception:
        return float("inf")
    if not np.isfinite(beta) or beta >= 0:
        return float("inf")
    return float(-np.log(2) / beta)


def compute_beta_stability(x: pd.Series, y: pd.Series, segments: int = 4) -> float:
    sample = min(len(x), len(y))
    if sample < segments * 10:
        return float("inf")

    step = sample // segments
    betas: list[float] = []
    for index in range(segments):
        start = index * step
        end = sample if index == segments - 1 else (index + 1) * step
        seg_x = x.iloc[start:end]
        seg_y = y.iloc[start:end]
        if len(seg_x) < 10:
            continue
        try:
            _, beta = estimate_ols_params(seg_x, seg_y)
        except Exception:
            continue
        betas.append(beta)

    if len(betas) < 2:
        return float("inf")

    denom = abs(float(np.mean(betas)))
    if denom < 1e-9:
        return float("inf")
    return float(np.std(betas, ddof=0) / denom)


def find_candidate_pairs(
    prices: pd.DataFrame,
    volumes: pd.DataFrame,
    corr_thresh: float,
    pval_thresh: float,
    hl_bounds: tuple[float, float],
    min_avg_volume: float,
    max_pairs: int,
) -> list[dict]:
    candidates: list[dict] = []
    tickers = list(prices.columns)

    for left, right in combinations(tickers, 2):
        series_x = prices[left].dropna()
        series_y = prices[right].dropna()
        merged = pd.concat([series_x, series_y], axis=1, join="inner").dropna()
        if len(merged) < 60:
            continue

        mean_volume_left = float(volumes[left].reindex(merged.index).fillna(0).mean())
        mean_volume_right = float(volumes[right].reindex(merged.index).fillna(0).mean())
        if mean_volume_left < min_avg_volume or mean_volume_right < min_avg_volume:
            continue

        corr = float(merged.iloc[:, 0].corr(merged.iloc[:, 1]))
        if not np.isfinite(corr) or corr < corr_thresh:
            continue

        try:
            _, pvalue, _ = coint(merged.iloc[:, 1], merged.iloc[:, 0])
        except Exception:
            continue
        if not np.isfinite(pvalue) or pvalue > pval_thresh:
            continue

        try:
            alpha, beta = estimate_ols_params(merged.iloc[:, 0], merged.iloc[:, 1])
        except Exception:
            continue
        spread = merged.iloc[:, 1] - (alpha + beta * merged.iloc[:, 0])
        half_life = compute_half_life(spread)
        if not (hl_bounds[0] <= half_life <= hl_bounds[1]):
            continue

        beta_stability = compute_beta_stability(merged.iloc[:, 0], merged.iloc[:, 1])
        if not np.isfinite(beta_stability):
            continue

        volume_score = np.log1p(mean_volume_left + mean_volume_right)
        score = float(
            (1.0 / max(pvalue, 1e-6))
            * corr
            * (1.0 / (half_life + 1.0))
            * (1.0 / (beta_stability + 0.1))
            * volume_score
        )
        candidates.append(
            {
                "pair": [left, right],
                "corr": round(corr, 6),
                "pvalue": round(float(pvalue), 6),
                "half_life": round(float(half_life), 4),
                "avg_volume_left": round(mean_volume_left, 2),
                "avg_volume_right": round(mean_volume_right, 2),
                "alpha": round(alpha, 6),
                "beta": round(beta, 6),
                "beta_stability": round(beta_stability, 6),
                "score": round(score, 6),
            }
        )

    candidates.sort(key=lambda item: item["score"], reverse=True)
    return candidates[:max_pairs]
