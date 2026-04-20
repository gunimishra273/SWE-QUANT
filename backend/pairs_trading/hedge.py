from __future__ import annotations

import numpy as np
import pandas as pd
import statsmodels.api as sm


def estimate_ols_params(x: pd.Series, y: pd.Series) -> tuple[float, float]:
    design = sm.add_constant(x.to_numpy(dtype=float))
    model = sm.OLS(y.to_numpy(dtype=float), design).fit()
    alpha, beta = model.params
    return float(alpha), float(beta)


def estimate_hedge_ratio(x: pd.Series, y: pd.Series, method: str = "ols") -> pd.Series:
    method_name = str(method or "ols").lower()
    if method_name != "kalman":
        _, beta = estimate_ols_params(x, y)
        return pd.Series(beta, index=y.index, dtype=float)

    try:
        from pykalman import KalmanFilter  # type: ignore
    except Exception:
        _, beta = estimate_ols_params(x, y)
        return pd.Series(beta, index=y.index, dtype=float)

    observation_matrices = np.asarray(
        [[[float(value), 1.0]] for value in x.to_numpy(dtype=float)],
        dtype=float,
    )
    kf = KalmanFilter(
        n_dim_obs=1,
        n_dim_state=2,
        initial_state_mean=[0.0, 0.0],
        transition_matrices=np.eye(2),
        observation_matrices=observation_matrices,
        transition_covariance=np.eye(2) * 0.001,
        observation_covariance=1.0,
    )
    state_means, _ = kf.filter(y.to_numpy(dtype=float))
    return pd.Series(state_means[:, 0], index=y.index, dtype=float)
