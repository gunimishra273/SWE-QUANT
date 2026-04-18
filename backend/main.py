from typing import List, Dict

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import numpy as np
import yfinance as yf
from statsmodels.tsa.stattools import coint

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


@app.get("/")
def home():
    return {"msg": "Backend working 🚀"}


@app.get("/fetch-data")
def fetch_data(
    ticker1: str = Query(...),
    ticker2: str = Query(...),
    period: str = Query("1y"),
    interval: str = Query("1d"),
):
    try:
        def get_close(ticker: str):
            hist = yf.Ticker(ticker).history(
                period=period,
                interval=interval,
                auto_adjust=False,
            )

            if hist is None or hist.empty:
                return None

            if "Close" in hist.columns:
                s = hist["Close"].copy()
            elif "Adj Close" in hist.columns:
                s = hist["Adj Close"].copy()
            else:
                return None

            s.name = ticker
            s.index = pd.to_datetime(s.index).tz_localize(None)
            return s

        s1 = get_close(ticker1)
        s2 = get_close(ticker2)

        if s1 is None:
            return {"success": False, "error": f"No data for {ticker1}", "data": []}
        if s2 is None:
            return {"success": False, "error": f"No data for {ticker2}", "data": []}

        df = pd.concat([s1, s2], axis=1, join="inner").dropna()

        if df.empty:
            return {"success": False, "error": "No overlapping data", "data": []}

        df.index.name = "Date"
        df = df.reset_index()

        df.columns = ["Date", "A", "B"]
        df["Date"] = pd.to_datetime(df["Date"]).dt.strftime("%Y-%m-%d")
        df["A"] = pd.to_numeric(df["A"], errors="coerce")
        df["B"] = pd.to_numeric(df["B"], errors="coerce")
        df = df.dropna()

        return {"success": True, "error": None, "data": df.to_dict(orient="records")}

    except Exception as e:
        return {"success": False, "error": str(e), "data": []}


@app.post("/analyze")
def analyze(data: List[Dict]):
    try:
        df = pd.DataFrame(data)

        df["A"] = pd.to_numeric(df["A"], errors="coerce")
        df["B"] = pd.to_numeric(df["B"], errors="coerce")
        df = df.dropna()

        if len(df) < 30:
            return {
                "success": False,
                "error": "Not enough data",
                "data": [],
                "beta": None,
                "pvalue": None,
            }

        score, pvalue, _ = coint(df["A"], df["B"])

        var_b = np.var(df["B"])
        if var_b == 0:
            return {
                "success": False,
                "error": "Zero variance in B",
                "data": [],
                "beta": None,
                "pvalue": float(pvalue),
            }

        beta = np.cov(df["A"], df["B"])[0, 1] / var_b

        df["spread"] = df["A"] - beta * df["B"]

        mean = df["spread"].mean()
        std = df["spread"].std()
        if std == 0 or pd.isna(std):
            std = 1

        df["z"] = (df["spread"] - mean) / std

        entry_threshold = 2
        exit_threshold = 0.5
        stop_loss = 3

        position = 0
        cum_pnl = 0.0
        signals = []
        pnl = []

        for i in range(len(df)):
            z = df.iloc[i]["z"]

            if position == 0:
                if z < -entry_threshold:
                    position = 1
                elif z > entry_threshold:
                    position = -1

            elif position == 1 and z > -exit_threshold:
                position = 0
            elif position == -1 and z < exit_threshold:
                position = 0

            if abs(z) > stop_loss:
                position = 0

            if i > 0:
                change = df.iloc[i]["spread"] - df.iloc[i - 1]["spread"]
                cum_pnl += position * change

            signals.append(position)
            pnl.append(cum_pnl)

        df["signal"] = signals
        df["pnl"] = pnl

        return {
            "success": True,
            "error": None,
            "beta": float(beta),
            "pvalue": float(pvalue),
            "data": df.to_dict(orient="records"),
        }

    except Exception as e:
        return {
            "success": False,
            "error": str(e),
            "data": [],
            "beta": None,
            "pvalue": None,
        }
