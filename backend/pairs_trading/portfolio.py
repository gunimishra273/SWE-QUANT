from __future__ import annotations

import numpy as np


def allocate_positions(pair_stats: list[dict], capital: float, risk_mode: str = "equal") -> dict[str, float]:
    if not pair_stats:
        return {}

    names = [row["pair_name"] for row in pair_stats]
    if risk_mode == "volatility":
        vols = np.array([max(float(row.get("volatility", 0.0)), 1e-6) for row in pair_stats], dtype=float)
        inv_vol = 1.0 / vols
        weights = inv_vol / inv_vol.sum()
    else:
        weights = np.repeat(1.0 / len(pair_stats), len(pair_stats))

    return {name: float(weight * capital) for name, weight in zip(names, weights)}
