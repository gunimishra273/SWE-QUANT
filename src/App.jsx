import { useMemo, useState, useEffect } from "react";
import Papa from "papaparse";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Scatter,
  ComposedChart,
  Brush,
  ReferenceLine,
} from "recharts";

/* ─── Bloomberg font injection ─────────────────────────────────────────── */
const FONT_URL =
  "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&display=swap";

const EMPTY_ANALYSIS = {
  alpha: null, beta: null, pvalue: null, metrics: null, trades: [],
};
const EMPTY_MULTI_ANALYSIS = {
  portfolio_metrics: null, portfolio_equity: [], pair_summaries: [],
  candidate_pairs: [], trades: [], windows: [], data_coverage: null,
};

/* ─── Palette ────────────────────────────────────────────────────────────── */
const C = {
  bg0: "#000000",
  bg1: "#0a0a0a",
  bg2: "#111111",
  bg3: "#1a1a1a",
  bg4: "#222222",
  border: "#2a2a2a",
  borderHi: "#404040",
  orange: "#FF6600",
  orangeDim: "#cc5200",
  orangeFaint: "rgba(255,102,0,0.1)",
  green: "#00cc44",
  greenFaint: "rgba(0,204,68,0.1)",
  red: "#ff3333",
  redFaint: "rgba(255,51,51,0.1)",
  blue: "#4499ff",
  yellow: "#ffcc00",
  white: "#ffffff",
  gray1: "#cccccc",
  gray2: "#888888",
  gray3: "#555555",
  gray4: "#333333",
};

export default function App() {
  const [active, setActive] = useState("dashboard");
  const [data, setData] = useState([]);
  const [result, setResult] = useState([]);
  const [analysis, setAnalysis] = useState(EMPTY_ANALYSIS);
  const [multiAnalysis, setMultiAnalysis] = useState(EMPTY_MULTI_ANALYSIS);
  const [loading, setLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [multiLoading, setMultiLoading] = useState(false);
  const [multiError, setMultiError] = useState("");
  const [threshold, setThreshold] = useState(1.0);
  const [source, setSource] = useState("csv");
  const [ticker1, setTicker1] = useState("RELIANCE.NS");
  const [ticker2, setTicker2] = useState("ONGC.NS");
  const [period, setPeriod] = useState("5y");
  const [interval, setIntervalValue] = useState("1d");
  const [rollingZEnabled, setRollingZEnabled] = useState(false);
  const [rollingWindow, setRollingWindow] = useState(20);
  const [universeText, setUniverseText] = useState(
    "RELIANCE.NS, ONGC.NS, TCS.NS, INFY.NS, HDFCBANK.NS, ICICIBANK.NS"
  );
  const [startDate, setStartDate] = useState("2020-01-01");
  const [endDate, setEndDate] = useState("2025-01-01");
  const [trainWindow, setTrainWindow] = useState(252);
  const [testWindow, setTestWindow] = useState(63);
  const [stepWindow, setStepWindow] = useState(63);
  const [corrThreshold, setCorrThreshold] = useState(0.8);
  const [pvalueThreshold, setPvalueThreshold] = useState(0.10);
  const [halfLifeMin, setHalfLifeMin] = useState(5);
  const [halfLifeMax, setHalfLifeMax] = useState(500);
  const [minAvgVolume, setMinAvgVolume] = useState(100000);
  const [initCapital, setInitCapital] = useState(100000);
  const [costBp, setCostBp] = useState(5);
  const [slippageBp, setSlippageBp] = useState(1);
  const [maxPairs, setMaxPairs] = useState(5);
  const [allocationMode, setAllocationMode] = useState("equal");
  const [optimizeThresholds, setOptimizeThresholds] = useState(true);

  /* inject font */
  useEffect(() => {
    if (!document.querySelector('link[data-bbg-font]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = FONT_URL;
      link.setAttribute("data-bbg-font", "1");
      document.head.appendChild(link);
    }
    document.body.style.margin = "0";
    document.body.style.padding = "0";
    document.body.style.background = C.bg0;
    document.body.style.fontFamily = "'IBM Plex Mono', 'Courier New', monospace";
  }, []);

  const sortedResult = useMemo(() => sortRowsByDate(result), [result]);
  const enriched = useMemo(() => ensurePnL(sortedResult), [sortedResult]);
  const overlayRows = useMemo(() => addPriceOverlay(enriched), [enriched]);
  const portfolioEquityRows = useMemo(
    () => ensurePortfolioRows(multiAnalysis.portfolio_equity || []),
    [multiAnalysis.portfolio_equity]
  );
  const combinedTrades = useMemo(
    () => [...(analysis.trades || []), ...(multiAnalysis.trades || [])],
    [analysis.trades, multiAnalysis.trades]
  );

  const stats = useMemo(() => {
    const metrics = analysis.metrics ?? {};
    const fallbackRisk = calcRisk(enriched);
    const buySignals = enriched.filter((r) => Number(r.signal) === 1).length;
    const sellSignals = enriched.filter((r) => Number(r.signal) === -1).length;
    return {
      finalPnl: metrics.final_pnl ?? enriched.at(-1)?.pnl ?? null,
      trades: metrics.total_trades ?? analysis.trades.length,
      buySignals, sellSignals,
      winRate: metrics.win_rate ?? null,
      sharpe: metrics.sharpe ?? fallbackRisk.sharpeRaw,
      maxDrawdown: metrics.max_drawdown ?? fallbackRisk.maxDrawdownRaw,
      profitFactor: metrics.profit_factor ?? null,
      avgTradePnl: metrics.avg_trade_pnl ?? null,
    };
  }, [analysis.metrics, analysis.trades.length, enriched]);

  const pairHealth = useMemo(
    () => buildPairHealth(analysis.pvalue, stats),
    [analysis.pvalue, stats]
  );

  return (
    <div style={S.shell}>
      <Sidebar active={active} setActive={setActive} />
      <div style={S.mainWrap}>
        <Topbar active={active} setActive={setActive} dataCount={data.length} resultCount={result.length} />
        <div style={S.main}>
          {active === "dashboard" && (
            <Dashboard data={data} stats={stats} threshold={threshold}
              setThreshold={setThreshold} pvalue={analysis.pvalue} beta={analysis.beta}
              pairHealth={pairHealth} multiAnalysis={multiAnalysis} />
          )}
          {active === "upload" && (
            <Upload data={data} setData={setData} setResult={setResult}
              setAnalysis={setAnalysis} setAnalysisError={setAnalysisError}
              source={source} setSource={setSource} ticker1={ticker1} setTicker1={setTicker1}
              ticker2={ticker2} setTicker2={setTicker2} period={period} setPeriod={setPeriod}
              interval={interval} setIntervalValue={setIntervalValue}
              universeText={universeText} setUniverseText={setUniverseText}
              startDate={startDate} setStartDate={setStartDate}
              endDate={endDate} setEndDate={setEndDate}
              setMultiAnalysis={setMultiAnalysis} setMultiError={setMultiError} />
          )}
          {active === "analysis" && (
            <Analysis data={data} enriched={enriched} overlayRows={overlayRows}
              setResult={setResult} setAnalysis={setAnalysis} loading={loading}
              setLoading={setLoading} threshold={threshold}
              rollingZEnabled={rollingZEnabled} setRollingZEnabled={setRollingZEnabled}
              rollingWindow={rollingWindow} setRollingWindow={setRollingWindow}
              ticker1={ticker1} ticker2={ticker2} analysis={analysis}
              analysisError={analysisError} setAnalysisError={setAnalysisError}
              pairHealth={pairHealth} multiAnalysis={multiAnalysis}
              setMultiAnalysis={setMultiAnalysis} multiLoading={multiLoading}
              setMultiLoading={setMultiLoading} multiError={multiError}
              setMultiError={setMultiError} universeText={universeText}
              startDate={startDate} endDate={endDate} trainWindow={trainWindow}
              setTrainWindow={setTrainWindow} testWindow={testWindow}
              setTestWindow={setTestWindow} stepWindow={stepWindow}
              setStepWindow={setStepWindow} corrThreshold={corrThreshold}
              setCorrThreshold={setCorrThreshold} pvalueThreshold={pvalueThreshold}
              setPvalueThreshold={setPvalueThreshold} halfLifeMin={halfLifeMin}
              setHalfLifeMin={setHalfLifeMin} halfLifeMax={halfLifeMax}
              setHalfLifeMax={setHalfLifeMax} minAvgVolume={minAvgVolume}
              setMinAvgVolume={setMinAvgVolume} initCapital={initCapital}
              setInitCapital={setInitCapital} costBp={costBp} setCostBp={setCostBp}
              slippageBp={slippageBp} setSlippageBp={setSlippageBp}
              maxPairs={maxPairs} setMaxPairs={setMaxPairs}
              allocationMode={allocationMode} setAllocationMode={setAllocationMode}
              optimizeThresholds={optimizeThresholds}
              setOptimizeThresholds={setOptimizeThresholds} />
          )}
          {active === "backtest" && (
            <Backtest enriched={enriched} stats={stats} pvalue={analysis.pvalue}
              beta={analysis.beta} multiAnalysis={multiAnalysis}
              portfolioEquityRows={portfolioEquityRows} />
          )}
          {active === "logs" && (
            <Logs trades={combinedTrades} setActive={setActive} />
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Sidebar ────────────────────────────────────────────────────────────── */
function Sidebar({ active, setActive }) {
  const items = [
    { id: "dashboard", fn: "F1", label: "OVERVIEW" },
    { id: "upload", fn: "F2", label: "UPLOAD DATA" },
    { id: "analysis", fn: "F3", label: "ANALYSIS" },
    { id: "backtest", fn: "F4", label: "BACKTEST" },
    { id: "logs", fn: "F5", label: "TRADE LOGS" },
  ];
  const [time, setTime] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setTime(new Date()), 1000); return () => clearInterval(t); }, []);

  return (
    <aside style={S.sidebar}>
      {/* Logo block */}
      <div style={S.brandBlock}>
        <div style={S.brandMark}>GRT</div>
        <div>
          <div style={S.brandTitle}>GANGA RIVER</div>
          <div style={{ ...S.brandTitle, marginTop: 2 }}>TRADING</div>
        </div>
      </div>

      <div style={S.divider} />

      {/* Time */}
      <div style={{ padding: "8px 0 14px", textAlign: "center" }}>
        <div style={{ color: C.orange, fontSize: 20, fontWeight: 700, letterSpacing: 2 }}>
          {time.toLocaleTimeString("en-US", { hour12: false })}
        </div>
        <div style={{ color: C.gray2, fontSize: 10, marginTop: 3 }}>
          {time.toLocaleDateString("en-US", { weekday: "short", year: "numeric", month: "short", day: "2-digit" }).toUpperCase()}
        </div>
      </div>

      <div style={S.divider} />
      <div style={{ height: 10 }} />

      <div style={{ color: C.gray3, fontSize: 9, letterSpacing: "0.18em", marginBottom: 8, paddingLeft: 4 }}>NAVIGATION</div>
      <div style={{ display: "grid", gap: 3 }}>
        {items.map((item) => (
          <button key={item.id} onClick={() => setActive(item.id)}
            style={{ ...S.navItem, ...(active === item.id ? S.navItemActive : {}) }}>
            <span style={{ color: active === item.id ? C.orange : C.gray3, fontSize: 9, minWidth: 22, fontWeight: 700 }}>{item.fn}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <div style={{ flex: 1 }} />
      <div style={S.divider} />
      <div style={{ paddingTop: 10 }}>
        <div style={{ color: C.gray3, fontSize: 9, letterSpacing: "0.14em", marginBottom: 6 }}>SYSTEM STATUS</div>
        <div style={S.statusRow}>
          <span style={S.dot} />
          <span style={{ color: C.green, fontSize: 11, fontWeight: 700 }}>BACKEND CONNECTED</span>
        </div>
        <div style={{ color: C.gray3, fontSize: 10, marginTop: 6 }}>v2.4.1 · NSE/BSE · LIVE</div>
      </div>
    </aside>
  );
}

/* ─── Topbar ─────────────────────────────────────────────────────────────── */
function Topbar({ active, dataCount, resultCount, setActive }) {
  const titleMap = {
    dashboard: "MARKET OVERVIEW",
    upload: "DATA UPLOAD",
    analysis: "STRATEGY ANALYSIS",
    backtest: "BACKTEST ENGINE",
    logs: "TRADE LOG",
  };
  const breadcrumb = { dashboard: "OVW", upload: "DTA", analysis: "ANL", backtest: "BKT", logs: "LOG" };

  return (
    <header style={S.topbar}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <div style={S.topbarBreadcrumb}>{breadcrumb[active]}</div>
        <div>
          <div style={S.pageTitle}>{titleMap[active]}</div>
          <div style={S.pageSub}>PAIRS TRADING ANALYTICS PLATFORM · NSE/BSE</div>
        </div>
      </div>
      <div style={S.topbarRight}>
        {active !== "dashboard" && (
          <button onClick={() => setActive("dashboard")} style={S.btnSecondary}>
            ← OVW
          </button>
        )}
        <StatChip label="RAW ROWS" value={dataCount} />
        <StatChip label="RESULT ROWS" value={resultCount} />
        <div style={S.liveBadge}><span style={S.dot} />LIVE</div>
      </div>
    </header>
  );
}

function StatChip({ label, value }) {
  return (
    <div style={S.statChip}>
      <div style={{ color: C.gray2, fontSize: 9, letterSpacing: "0.12em" }}>{label}</div>
      <div style={{ color: C.orange, fontSize: 16, fontWeight: 700, marginTop: 2 }}>{value}</div>
    </div>
  );
}

/* ─── Dashboard ──────────────────────────────────────────────────────────── */
function Dashboard({ data, stats, threshold, setThreshold, pvalue, beta, pairHealth, multiAnalysis }) {
  const pm = multiAnalysis.portfolio_metrics ?? {};
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* KPI strip */}
      <div style={S.kpiStrip}>
        <KpiCard label="ROWS LOADED" value={data.length || 0} color={C.blue} />
        <KpiCard label="COINT p-VALUE" value={formatNumber(pvalue)} color={getPValueColor(pvalue)} />
        <KpiCard label="BETA (OLS)" value={formatNumber(beta)} color={C.orange} />
        <KpiCard label="FINAL PnL" value={formatNumber(stats.finalPnl)} color={Number(stats.finalPnl) >= 0 ? C.green : C.red} />
        <KpiCard label="TOTAL TRADES" value={stats.trades || 0} color={C.white} />
        <KpiCard label="WIN RATE" value={formatPercent(stats.winRate)} color={Number(stats.winRate) >= 0.5 ? C.green : C.yellow} />
        <KpiCard label="SHARPE" value={formatNumber(stats.sharpe)} color={Number(stats.sharpe) >= 1 ? C.green : C.yellow} />
        <KpiCard label="MAX DRAWDOWN" value={formatNumber(stats.maxDrawdown)} color={C.red} />
      </div>

      <div style={S.grid2}>
        {/* Controls */}
        <Panel title="STRATEGY CONTROLS" tag="PAIRS">
          <div style={{ marginBottom: 14 }}>
            <div style={S.fieldLabel}>Z-SCORE ENTRY THRESHOLD</div>
            <input type="range" min="0.5" max="3" step="0.1" value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))} style={S.slider} />
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
              <span style={{ color: C.orange, fontSize: 24, fontWeight: 700 }}>{threshold.toFixed(1)}σ</span>
              <div style={{ textAlign: "right" }}>
                <div style={S.fieldLabel}>EXIT AT</div>
                <div style={{ color: C.gray1, fontSize: 14, fontWeight: 700 }}>{Math.max(threshold / 4, 0.1).toFixed(2)}σ</div>
              </div>
            </div>
          </div>
          <div style={S.divider} />
          <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <MiniMetric label="BUY SIGNALS" value={stats.buySignals} color={C.green} />
            <MiniMetric label="SELL SIGNALS" value={stats.sellSignals} color={C.red} />
          </div>
        </Panel>

        <PairHealthCard pairHealth={pairHealth} />
      </div>

      {/* Multi-pair strip */}
      <Panel title="MULTI-PAIR WALK-FORWARD" tag={multiAnalysis.pair_summaries?.length ? `${multiAnalysis.pair_summaries.length} PAIR RUNS` : "NOT RUN"}>
        <div style={S.kpiStrip}>
          <KpiCard label="PORT. RETURN" value={formatPercent(pm.total_return)} color={Number(pm.total_return) >= 0 ? C.green : C.red} />
          <KpiCard label="PORT. SHARPE" value={formatNumber(pm.sharpe)} color={C.orange} />
          <KpiCard label="PORT. MAX DD" value={formatPercent(pm.max_drawdown)} color={C.red} />
          <KpiCard label="PORT. TRADES" value={pm.trade_count ?? 0} color={C.white} />
        </div>
        <div style={{ ...S.noteBox, marginTop: 14 }}>
          USE ANALYSIS TAB TO RUN UNIVERSE SCAN · PAIR SELECTION · THRESHOLD TUNING · WALK-FORWARD BACKTEST
        </div>
      </Panel>

      <div style={S.grid2}>
        <Panel title="WORKFLOW" tag="">
          <ol style={S.workflowList}>
            {["Upload CSV with columns: Date, A, B",
              "Or load market data via Yahoo Finance API",
              "Run analysis — cointegration, spread, z-score",
              "Review BUY/SELL entry signals on chart",
              "Inspect trade log and risk-adjusted metrics"].map((step, i) => (
              <li key={i} style={{ display: "flex", gap: 12, marginBottom: 10 }}>
                <span style={{ color: C.orange, fontWeight: 700, minWidth: 18 }}>{i + 1}.</span>
                <span style={{ color: C.gray1, fontSize: 12 }}>{step}</span>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title="SIGNAL SUMMARY" tag="LATEST OUTPUT">
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            <SignalBlock label="BUY" count={stats.buySignals} color={C.green} faint={C.greenFaint} />
            <SignalBlock label="SELL" count={stats.sellSignals} color={C.red} faint={C.redFaint} />
          </div>
          <div style={{ ...S.noteBox, marginTop: 14 }}>RUN ANALYSIS TAB TO REFRESH PAIR DIAGNOSTICS AND TRADE LOG</div>
        </Panel>
      </div>
    </div>
  );
}

function KpiCard({ label, value, color }) {
  return (
    <div style={S.kpiCard}>
      <div style={S.kpiLabel}>{label}</div>
      <div style={{ ...S.kpiValue, color: color || C.white }}>{value ?? "-"}</div>
    </div>
  );
}

function MiniMetric({ label, value, color }) {
  return (
    <div style={{ padding: "10px 12px", background: C.bg3, border: `1px solid ${C.border}` }}>
      <div style={S.fieldLabel}>{label}</div>
      <div style={{ color: color || C.white, fontSize: 20, fontWeight: 700, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function SignalBlock({ label, count, color, faint }) {
  return (
    <div style={{ flex: 1, minWidth: 140, background: faint, border: `1px solid ${color}`, padding: "16px 20px" }}>
      <div style={{ color, fontSize: 11, fontWeight: 700, letterSpacing: "0.14em" }}>{label}</div>
      <div style={{ color, fontSize: 36, fontWeight: 700, marginTop: 6 }}>{count}</div>
    </div>
  );
}

function PairHealthCard({ pairHealth }) {
  const scoreColor = pairHealth.score >= 75 ? C.green : pairHealth.score >= 50 ? C.yellow : C.red;
  return (
    <Panel title="PAIR HEALTH" tag={pairHealth.status}
      tagColor={pairHealth.tagColor}>
      <div style={{ display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ ...S.scoreRing, borderColor: scoreColor }}>
          <span style={{ color: scoreColor, fontSize: 24, fontWeight: 700 }}>{pairHealth.score}</span>
          <span style={{ color: C.gray3, fontSize: 9, marginTop: 2 }}>/100</span>
        </div>
        <div style={{ display: "grid", gap: 10, flex: 1 }}>
          <div>
            <div style={S.fieldLabel}>TRADABILITY</div>
            <div style={{ color: scoreColor, fontSize: 16, fontWeight: 700, marginTop: 3 }}>{pairHealth.score}/100</div>
          </div>
          <div>
            <div style={S.fieldLabel}>RECOMMENDATION</div>
            <div style={{ color: scoreColor, fontSize: 16, fontWeight: 700, marginTop: 3 }}>{pairHealth.recommendation.toUpperCase()}</div>
          </div>
        </div>
      </div>
      <div style={{ ...S.noteBox, marginTop: 14 }}>{pairHealth.reason.toUpperCase()}</div>
    </Panel>
  );
}

/* ─── Upload ─────────────────────────────────────────────────────────────── */
function Upload({ data, setData, setResult, setAnalysis, setAnalysisError, source, setSource,
  ticker1, setTicker1, ticker2, setTicker2, period, setPeriod, interval, setIntervalValue,
  universeText, setUniverseText, startDate, setStartDate, endDate, setEndDate,
  setMultiAnalysis, setMultiError }) {
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const resetAll = () => {
    setResult([]); setAnalysis(EMPTY_ANALYSIS); setAnalysisError("");
    setMultiAnalysis(EMPTY_MULTI_ANALYSIS); setMultiError("");
  };

  const handleCsvFile = (file) => {
    if (!file) return;
    setError(""); setLoading(true); setFileName(file.name);
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: (parsed) => {
        try {
          const clean = (parsed.data || [])
            .filter((r) => r && r.Date && r.A !== undefined && r.B !== undefined)
            .map((r) => ({ Date: r.Date, A: Number(r.A), B: Number(r.B) }))
            .filter((r) => Number.isFinite(r.A) && Number.isFinite(r.B));
          setData(clean); resetAll();
        } catch { setError("PARSE ERROR: INVALID CSV FORMAT"); }
        finally { setLoading(false); }
      },
      error: () => { setError("READ ERROR: COULD NOT OPEN FILE"); setLoading(false); },
    });
  };

  const loadFromYahoo = async () => {
    setError(""); setLoading(true);
    try {
      const params = new URLSearchParams({ ticker1, ticker2, period, interval });
      const res = await fetch(`http://127.0.0.1:8000/fetch-data?${params}`);
      const json = await res.json();
      if (!res.ok || !json.success) { setError(json.detail || json.error || "FETCH FAILED"); return; }
      setData(json.data || []); resetAll(); setFileName(`${ticker1} VS ${ticker2}`);
    } catch { setError("CONNECTION ERROR: BACKEND UNREACHABLE"); }
    finally { setLoading(false); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel title="DATA SOURCE" tag="INPUT">
        <div style={{ display: "flex", gap: 8, marginBottom: 18 }}>
          {["csv", "yahoo"].map((s) => (
            <button key={s} onClick={() => setSource(s)}
              style={{ ...S.tabBtn, ...(source === s ? S.tabBtnActive : {}) }}>
              {s === "csv" ? "CSV FILE" : "YAHOO FINANCE"}
            </button>
          ))}
        </div>

        {source === "csv" ? (
          <div onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); handleCsvFile(e.dataTransfer.files[0]); }}
            onClick={() => document.getElementById("fileInput")?.click()}
            style={S.dropZone}>
            <div style={{ color: C.orange, fontSize: 28, marginBottom: 10 }}>▲</div>
            <div style={{ color: C.gray1, fontSize: 13, fontWeight: 700 }}>CLICK OR DRAG CSV HERE</div>
            <div style={{ color: C.gray3, fontSize: 11, marginTop: 6 }}>REQUIRED COLUMNS: DATE · A · B</div>
            {loading && <div style={{ color: C.orange, marginTop: 12, fontSize: 11 }}>PARSING FILE...</div>}
            {fileName && !loading && <div style={{ color: C.green, marginTop: 12, fontSize: 11, fontWeight: 700 }}>✓ {fileName}</div>}
            {error && <div style={{ color: C.red, marginTop: 10, fontSize: 11 }}>{error}</div>}
            <input id="fileInput" type="file" accept=".csv"
              onChange={(e) => handleCsvFile(e.target.files?.[0])} style={{ display: "none" }} />
          </div>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            <div style={S.grid2}>
              <div>
                <div style={S.fieldLabel}>TICKER 1</div>
                <input value={ticker1} onChange={(e) => setTicker1(e.target.value)}
                  placeholder="RELIANCE.NS" style={S.input} />
              </div>
              <div>
                <div style={S.fieldLabel}>TICKER 2</div>
                <input value={ticker2} onChange={(e) => setTicker2(e.target.value)}
                  placeholder="ONGC.NS" style={S.input} />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div>
                <div style={S.fieldLabel}>PERIOD</div>
                <select value={period} onChange={(e) => setPeriod(e.target.value)} style={S.select}>
                  {["1mo","3mo","6mo","1y","2y","3y","5y","10y","max"].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div>
                <div style={S.fieldLabel}>INTERVAL</div>
                <select value={interval} onChange={(e) => setIntervalValue(e.target.value)} style={S.select}>
                  {["1d","1wk","1mo"].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
            </div>
            <div style={S.noteBox}>
              COINTEGRATION IS WINDOW-SENSITIVE. START WITH 3Y-5Y DAILY DATA FOR PAIRS LIKE KO / PEP, THEN CHECK WHETHER THE p-VALUE STAYS LOW ACROSS DIFFERENT WINDOWS.
            </div>
            <button onClick={loadFromYahoo} style={S.btnPrimary} disabled={loading}>
              {loading ? "FETCHING DATA..." : "LOAD FROM YAHOO FINANCE"}
            </button>
            {error && <Callout tone="error" text={error} />}
          </div>
        )}
      </Panel>

      <Panel title="UNIVERSE CONFIGURATION" tag="MULTI-PAIR">
        <div style={{ display: "grid", gap: 12 }}>
          <div>
            <div style={S.fieldLabel}>TICKER UNIVERSE (COMMA-SEPARATED)</div>
            <textarea value={universeText} onChange={(e) => setUniverseText(e.target.value)}
              rows={3} style={S.textarea} placeholder="RELIANCE.NS, ONGC.NS, TCS.NS..." />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <div style={S.fieldLabel}>START DATE</div>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={S.input} />
            </div>
            <div>
              <div style={S.fieldLabel}>END DATE</div>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} style={S.input} />
            </div>
          </div>
          <div style={S.noteBox}>
            UNIVERSE SCAN USES ADJUSTED CLOSES · LIQUIDITY FILTERS · COINTEGRATION TESTS · HALF-LIFE CHECKS · WALK-FORWARD WINDOWS
          </div>
        </div>
      </Panel>

      <Panel title="DATA PREVIEW" tag={`${data.length} ROWS`}>
        {data.length ? (
          <div style={S.tableWrap}>
            <table style={S.table}>
              <thead>
                <tr>
                  {["DATE","PRICE A","PRICE B"].map((h) => (
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.slice(0, 8).map((row, i) => (
                  <tr key={i} style={i % 2 === 0 ? {} : { background: C.bg2 }}>
                    <td style={S.td}>{row.Date}</td>
                    <td style={{ ...S.td, color: C.blue }}>{formatNumber(row.A)}</td>
                    <td style={{ ...S.td, color: C.orange }}>{formatNumber(row.B)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={S.emptyState}>NO DATA LOADED · UPLOAD CSV OR FETCH FROM YAHOO FINANCE</div>
        )}
      </Panel>
    </div>
  );
}

/* ─── Analysis ───────────────────────────────────────────────────────────── */
function Analysis({ data, enriched, overlayRows, setResult, setAnalysis, loading, setLoading,
  threshold, rollingZEnabled, setRollingZEnabled, rollingWindow, setRollingWindow,
  ticker1, ticker2, analysis, analysisError, setAnalysisError, pairHealth,
  multiAnalysis, setMultiAnalysis, multiLoading, setMultiLoading, multiError, setMultiError,
  universeText, startDate, endDate, trainWindow, setTrainWindow, testWindow, setTestWindow,
  stepWindow, setStepWindow, corrThreshold, setCorrThreshold, pvalueThreshold, setPvalueThreshold,
  halfLifeMin, setHalfLifeMin, halfLifeMax, setHalfLifeMax, minAvgVolume, setMinAvgVolume,
  initCapital, setInitCapital, costBp, setCostBp, slippageBp, setSlippageBp,
  maxPairs, setMaxPairs, allocationMode, setAllocationMode, optimizeThresholds, setOptimizeThresholds }) {

  const latest = enriched.at(-1);
  const chartRows = useMemo(() => addSignalMarkers(enriched), [enriched]);

  const runAnalysis = async () => {
    if (!data.length) { setAnalysisError("ERR: NO DATA · UPLOAD OR FETCH PAIR DATA FIRST"); return; }
    setLoading(true); setAnalysisError("");
    try {
      const params = new URLSearchParams({
        entry_threshold: threshold.toFixed(2),
        exit_threshold: Math.max(threshold / 4, 0.1).toFixed(2),
        stop_loss: (threshold + 1).toFixed(2),
      });
      if (rollingZEnabled) params.set("rolling_window", String(Math.max(5, Number(rollingWindow) || 20)));
      const res = await fetch(`http://127.0.0.1:8000/analyze?${params}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (!res.ok || !json.success) { setAnalysisError(json.detail || json.error || "ANALYSIS FAILED"); return; }
      setResult(json.data || []);
      setAnalysis({ alpha: json.alpha ?? null, beta: json.beta ?? null, pvalue: json.pvalue ?? null, metrics: json.metrics ?? null, trades: json.trades ?? [] });
    } catch { setAnalysisError("ERR: BACKEND NOT REACHABLE · CHECK SERVER STATUS"); }
    finally { setLoading(false); }
  };

  const runMultiAnalysis = async () => {
    const tickers = universeText.split(",").map((v) => v.trim()).filter(Boolean);
    if (tickers.length < 2) { setMultiError("ERR: MIN 2 TICKERS REQUIRED FOR WALK-FORWARD ENGINE"); return; }
    setMultiLoading(true); setMultiError("");
    try {
      const params = new URLSearchParams({
        tickers: tickers.join(","), start_date: startDate, end_date: endDate,
        train_window: String(Math.max(60, Number(trainWindow) || 252)),
        test_window: String(Math.max(20, Number(testWindow) || 63)),
        step_window: String(Math.max(20, Number(stepWindow) || 63)),
        corr_threshold: Number(corrThreshold).toFixed(2),
        pvalue_threshold: Number(pvalueThreshold).toFixed(2),
        half_life_min: String(Math.max(1, Number(halfLifeMin) || 5)),
        half_life_max: String(Math.max(2, Number(halfLifeMax) || 500)),
        min_avg_volume: String(Math.max(0, Number(minAvgVolume) || 0)),
        init_capital: String(Math.max(1000, Number(initCapital) || 100000)),
        cost_bp: String(Math.max(0, Number(costBp) || 0)),
        slippage_bp: String(Math.max(0, Number(slippageBp) || 0)),
        max_pairs: String(Math.max(1, Number(maxPairs) || 5)),
        allocation_mode: allocationMode,
        optimize_thresholds: String(Boolean(optimizeThresholds)),
        entry_z: threshold.toFixed(2), exit_z: Math.max(threshold / 4, 0.1).toFixed(2),
        stop_z: (threshold + 3).toFixed(2),
      });
      const res = await fetch(`http://127.0.0.1:8000/walk-forward?${params}`);
      const json = await res.json();
      if (!res.ok || !json.success) { setMultiError(json.detail || json.error || "WALK-FORWARD FAILED"); return; }
      setMultiAnalysis({
        portfolio_metrics: json.portfolio_metrics ?? null,
        portfolio_equity: json.portfolio_equity ?? [],
        pair_summaries: json.pair_summaries ?? [],
        candidate_pairs: json.candidate_pairs ?? [],
        trades: json.trades ?? [], windows: json.windows ?? [],
        data_coverage: json.data_coverage ?? null,
      });
    } catch { setMultiError("ERR: BACKEND NOT REACHABLE FOR MULTI-PAIR ANALYSIS"); }
    finally { setMultiLoading(false); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* Engine header */}
      <Panel title="ANALYSIS ENGINE" tag={`ENTRY ${threshold.toFixed(2)}σ · EXIT ${Math.max(threshold / 4, 0.1).toFixed(2)}σ · STOP ${(threshold + 1).toFixed(2)}σ`}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <label style={S.togglePill}>
              <input type="checkbox" checked={rollingZEnabled}
                onChange={(e) => setRollingZEnabled(e.target.checked)} style={{ accentColor: C.orange }} />
              <span>ROLLING Z</span>
            </label>
            {rollingZEnabled && (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={S.fieldLabel}>WINDOW</span>
                <input type="number" min="5" max="120" value={rollingWindow}
                  onChange={(e) => setRollingWindow(Math.max(5, Number(e.target.value) || 20))}
                  style={{ ...S.input, width: 70, textAlign: "center" }} />
              </div>
            )}
            <div style={S.tag}>{rollingZEnabled ? `ROLLING ${rollingWindow}D` : "STATIC Z-SCORE"}</div>
          </div>
          <button onClick={runAnalysis} disabled={loading} style={{ ...S.btnPrimary, opacity: loading ? 0.7 : 1 }}>
            {loading ? "RUNNING..." : "▶ RUN PAIR TRADING"}
          </button>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
          {[
            { l: "ROWS", v: enriched.length || 0 },
            { l: "ALPHA", v: formatNumber(analysis.alpha) },
            { l: "BETA", v: formatNumber(analysis.beta) },
            { l: "p-VALUE", v: formatNumber(analysis.pvalue) },
            { l: "LAST SIGNAL", v: signalText(latest?.signal) },
            { l: "FINAL PnL", v: formatNumber(analysis.metrics?.final_pnl) },
          ].map(({ l, v }) => (
            <div key={l} style={S.inlineStat}>
              <span style={S.inlineLabel}>{l}</span>
              <span style={S.inlineVal}>{v}</span>
            </div>
          ))}
        </div>

        {loading && <Callout tone="info" text="RUNNING COINTEGRATION TEST AND BACKTEST ENGINE..." />}
        {analysisError && <Callout tone="error" text={analysisError} />}
      </Panel>

      <div style={S.grid2}>
        <PairHealthCard pairHealth={pairHealth} />
        <Panel title="BACKTEST DIAGNOSTICS" tag="BACKEND METRICS">
          {[
            ["FINAL PnL", formatNumber(analysis.metrics?.final_pnl)],
            ["TOTAL TRADES", analysis.metrics?.total_trades ?? 0],
            ["WIN RATE", formatPercent(analysis.metrics?.win_rate)],
            ["SHARPE RATIO", formatNumber(analysis.metrics?.sharpe)],
            ["MAX DRAWDOWN", formatNumber(analysis.metrics?.max_drawdown)],
            ["PROFIT FACTOR", formatRatio(analysis.metrics?.profit_factor)],
          ].map(([label, value]) => (
            <MetricRow key={label} label={label} value={value} />
          ))}
        </Panel>
      </div>

      {/* Spread / Z chart */}
      <Panel title="SPREAD & Z-SCORE" tag="ENTRY SIGNALS">
        {chartRows.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 900, height: 400 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                  <XAxis type="number" dataKey="timestamp" domain={["dataMin","dataMax"]}
                    tickFormatter={formatAxisDate} minTickGap={32} scale="time"
                    tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <YAxis yAxisId="spread" domain={["auto","auto"]} stroke={C.blue}
                    tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <YAxis yAxisId="z" orientation="right" domain={["auto","auto"]} stroke={C.red}
                    tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <Tooltip cursor={{ stroke: C.gray3, strokeDasharray: "4 4" }} content={<SpreadChartTooltip />} />
                  <ReferenceLine yAxisId="z" y={0} stroke={C.gray3} strokeDasharray="4 4" />
                  <ReferenceLine yAxisId="z" y={threshold} stroke={C.red} strokeDasharray="4 4" />
                  <ReferenceLine yAxisId="z" y={-threshold} stroke={C.green} strokeDasharray="4 4" />
                  <Line yAxisId="spread" type="monotone" dataKey="spread" stroke={C.blue} dot={false} name="SPREAD" />
                  <Line yAxisId="z" type="monotone" dataKey="z" stroke={C.red} dot={false} name="Z-SCORE" />
                  <Scatter yAxisId="spread" dataKey="buyMarker" fill={C.green} shape={<TradeMarker direction="up" />} name="BUY" />
                  <Scatter yAxisId="spread" dataKey="sellMarker" fill={C.red} shape={<TradeMarker direction="down" />} name="SELL" />
                  <Brush dataKey="timestamp" height={18} stroke={C.orange} travellerWidth={8} tickFormatter={formatBrushDate}
                    fill={C.bg2} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={S.emptyState}>RUN ANALYSIS TO SEE SPREAD AND Z-SCORE CHART</div>
        )}
      </Panel>

      {/* Price overlay */}
      <Panel title="PRICE OVERLAY" tag="REBASED TO 100">
        {overlayRows.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 900, height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={overlayRows}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                  <XAxis type="number" dataKey="timestamp" domain={["dataMin","dataMax"]}
                    tickFormatter={formatAxisDate} minTickGap={32} scale="time"
                    tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <YAxis domain={["auto","auto"]} tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <Tooltip cursor={{ stroke: C.gray3, strokeDasharray: "4 4" }}
                    formatter={(v, n) => [formatTooltipValue(v), n]} labelFormatter={formatTooltipDate} />
                  <Line type="monotone" dataKey="A_norm" stroke={C.blue} dot={false} name={`${ticker1} (REBASED)`} />
                  <Line type="monotone" dataKey="B_norm" stroke={C.orange} dot={false} name={`${ticker2} (REBASED)`} />
                  <Brush dataKey="timestamp" height={18} stroke={C.orange} travellerWidth={8}
                    tickFormatter={formatBrushDate} fill={C.bg2} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={S.emptyState}>PRICE OVERLAY APPEARS AFTER DATA IS LOADED</div>
        )}
      </Panel>

      {/* PnL curve */}
      <Panel title="PnL CURVE" tag="CUMULATIVE PERFORMANCE">
        {enriched.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 900, height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={enriched}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                  <XAxis type="number" dataKey="timestamp" domain={["dataMin","dataMax"]}
                    tickFormatter={formatAxisDate} minTickGap={32} scale="time"
                    tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <YAxis domain={["auto","auto"]} tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <Tooltip cursor={{ stroke: C.gray3, strokeDasharray: "4 4" }}
                    formatter={(v, n) => [formatTooltipValue(v), n]} labelFormatter={formatTooltipDate} />
                  <Line type="monotone" dataKey="pnl" stroke={C.green} dot={false} name="PnL" />
                  <Brush dataKey="timestamp" height={18} stroke={C.green} travellerWidth={8}
                    tickFormatter={formatBrushDate} fill={C.bg2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={S.emptyState}>PnL CURVE APPEARS AFTER ANALYSIS</div>
        )}
      </Panel>

      {/* Multi-pair engine */}
      <Panel title="MULTI-PAIR WALK-FORWARD ENGINE"
        tag={`${universeText.split(",").filter(Boolean).length} TICKERS IN UNIVERSE`}>
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
          <button onClick={runMultiAnalysis} disabled={multiLoading}
            style={{ ...S.btnPrimary, background: `linear-gradient(135deg, ${C.orangeDim}, ${C.orange})`, opacity: multiLoading ? 0.7 : 1 }}>
            {multiLoading ? "RUNNING WALK-FORWARD..." : "▶ RUN MULTI-PAIR WALK-FORWARD"}
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 14 }}>
          {[
            ["TRAIN DAYS", trainWindow, setTrainWindow, 60],
            ["TEST DAYS", testWindow, setTestWindow, 20],
            ["STEP DAYS", stepWindow, setStepWindow, 20],
            ["CORR FLOOR", corrThreshold, setCorrThreshold, null],
            ["p-VALUE CAP", pvalueThreshold, setPvalueThreshold, null],
            ["MAX PAIRS", maxPairs, setMaxPairs, 1],
            ["HALF-LIFE MIN", halfLifeMin, setHalfLifeMin, 1],
            ["HALF-LIFE MAX", halfLifeMax, setHalfLifeMax, 2],
            ["MIN AVG VOL", minAvgVolume, setMinAvgVolume, 0],
            ["INIT CAPITAL", initCapital, setInitCapital, 1000],
            ["COST BPS", costBp, setCostBp, 0],
            ["SLIPPAGE BPS", slippageBp, setSlippageBp, 0],
          ].map(([label, val, setter, min]) => (
            <div key={label}>
              <div style={S.fieldLabel}>{label}</div>
              <input type="number" min={min ?? undefined} value={val}
                onChange={(e) => setter(Number(e.target.value))} style={S.input} />
            </div>
          ))}
        </div>

        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
          <label style={S.togglePill}>
            <input type="checkbox" checked={optimizeThresholds}
              onChange={(e) => setOptimizeThresholds(e.target.checked)} style={{ accentColor: C.orange }} />
            <span>OPTIMIZE THRESHOLDS IN-SAMPLE</span>
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={S.fieldLabel}>ALLOCATION</span>
            <select value={allocationMode} onChange={(e) => setAllocationMode(e.target.value)} style={S.select}>
              <option value="equal">EQUAL CAPITAL</option>
              <option value="volatility">RISK PARITY</option>
            </select>
          </div>
        </div>

        {multiLoading && <Callout tone="info" text="SCANNING UNIVERSE · SELECTING PAIRS · FITTING WINDOWS · AGGREGATING PORTFOLIO..." />}
        {multiError && <Callout tone="error" text={multiError} />}
      </Panel>

      <div style={S.grid2}>
        <Panel title="PORTFOLIO DIAGNOSTICS" tag="OUT-OF-SAMPLE">
          {[
            ["TOTAL RETURN", formatPercent(multiAnalysis.portfolio_metrics?.total_return)],
            ["CAGR", formatPercent(multiAnalysis.portfolio_metrics?.cagr)],
            ["SHARPE RATIO", formatNumber(multiAnalysis.portfolio_metrics?.sharpe)],
            ["MAX DRAWDOWN", formatPercent(multiAnalysis.portfolio_metrics?.max_drawdown)],
            ["TOTAL TRADES", multiAnalysis.portfolio_metrics?.trade_count ?? 0],
            ["WIN RATE", formatPercent(multiAnalysis.portfolio_metrics?.win_rate)],
          ].map(([label, value]) => <MetricRow key={label} label={label} value={value} />)}
        </Panel>

        <Panel title="UNIVERSE COVERAGE" tag="DATA SPAN">
          {multiAnalysis.data_coverage ? (
            [
              ["TOTAL ROWS", multiAnalysis.data_coverage.rows ?? 0],
              ["START DATE", multiAnalysis.data_coverage.start],
              ["END DATE", multiAnalysis.data_coverage.end],
              ["TICKERS", (multiAnalysis.data_coverage.tickers || []).join(", ")],
            ].map(([label, value]) => <MetricRow key={label} label={label} value={value} />)
          ) : (
            <div style={S.emptyState}>RUN MULTI-PAIR ENGINE TO POPULATE COVERAGE</div>
          )}
        </Panel>
      </div>

      <div style={S.grid2}>
        <DataTablePanel title="CANDIDATE PAIRS"
          subtitle="PAIRS PASSING TRAIN-WINDOW FILTERS · RANKED BY COMPOSITE SCORE"
          rows={multiAnalysis.candidate_pairs || []}
          columns={[
            { key: "pair", label: "PAIR", render: (r) => joinPair(r.pair) },
            { key: "corr", label: "CORR", render: (r) => formatNumber(r.corr) },
            { key: "pvalue", label: "p-VALUE", render: (r) => formatNumber(r.pvalue) },
            { key: "half_life", label: "HALF-LIFE", render: (r) => formatNumber(r.half_life) },
            { key: "score", label: "SCORE", render: (r) => formatNumber(r.score) },
          ]} emptyText="NO CANDIDATE PAIRS · RUN WALK-FORWARD ENGINE" />

        <DataTablePanel title="WALK-FORWARD WINDOWS"
          subtitle="TRAIN/TEST SEGMENTS WITH SELECTED PAIRS"
          rows={multiAnalysis.windows || []}
          columns={[
            { key: "train_start", label: "TRAIN START" },
            { key: "test_start", label: "TEST START" },
            { key: "test_end", label: "TEST END" },
            { key: "pairs", label: "PAIRS", render: (r) => (r.pairs || []).join(", ") },
            { key: "ending_equity", label: "EQUITY", render: (r) => formatNumber(r.ending_equity) },
          ]} emptyText="NO WINDOWS · RUN WALK-FORWARD ENGINE" />
      </div>
    </div>
  );
}

/* ─── Backtest ───────────────────────────────────────────────────────────── */
function Backtest({ enriched, stats, pvalue, beta, multiAnalysis, portfolioEquityRows }) {
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={S.kpiStrip}>
        <KpiCard label="COINT p-VALUE" value={formatNumber(pvalue)} color={getPValueColor(pvalue)} />
        <KpiCard label="BETA (OLS)" value={formatNumber(beta)} color={C.orange} />
        <KpiCard label="FINAL PnL" value={formatNumber(stats.finalPnl)} color={Number(stats.finalPnl) >= 0 ? C.green : C.red} />
        <KpiCard label="TOTAL TRADES" value={stats.trades || 0} color={C.white} />
        <KpiCard label="WIN RATE" value={formatPercent(stats.winRate)} color={Number(stats.winRate) >= 0.5 ? C.green : C.yellow} />
        <KpiCard label="SHARPE" value={formatNumber(stats.sharpe)} color={Number(stats.sharpe) >= 1 ? C.green : C.yellow} />
        <KpiCard label="MAX DRAWDOWN" value={formatNumber(stats.maxDrawdown)} color={C.red} />
        <KpiCard label="PROFIT FACTOR" value={formatRatio(stats.profitFactor)} color={C.blue} />
      </div>

      <Panel title="STRATEGY PnL CURVE" tag="SINGLE-PAIR BACKTEST">
        {enriched.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 900, height: 340 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={enriched}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                  <XAxis type="number" dataKey="timestamp" domain={["dataMin","dataMax"]}
                    tickFormatter={formatAxisDate} minTickGap={32} scale="time"
                    tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <YAxis domain={["auto","auto"]} tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <Tooltip cursor={{ stroke: C.gray3, strokeDasharray: "4 4" }}
                    formatter={(v, n) => [formatTooltipValue(v), n]} labelFormatter={formatTooltipDate} />
                  <Line type="monotone" dataKey="pnl" stroke={C.green} dot={false} name="PnL" strokeWidth={2} />
                  <Brush dataKey="timestamp" height={18} stroke={C.green} travellerWidth={8}
                    tickFormatter={formatBrushDate} fill={C.bg2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : <div style={S.emptyState}>NO BACKTEST DATA · RUN ANALYSIS FIRST</div>}
      </Panel>

      <Panel title="PORTFOLIO EQUITY CURVE" tag="MULTI-PAIR WALK-FORWARD">
        {portfolioEquityRows.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 900, height: 340 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={portfolioEquityRows}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                  <XAxis type="number" dataKey="timestamp" domain={["dataMin","dataMax"]}
                    tickFormatter={formatAxisDate} minTickGap={32} scale="time"
                    tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <YAxis domain={["auto","auto"]} tick={{ fill: C.gray2, fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                  <Tooltip cursor={{ stroke: C.gray3, strokeDasharray: "4 4" }}
                    formatter={(v, n) => [formatTooltipValue(v), n]} labelFormatter={formatTooltipDate} />
                  <Line type="monotone" dataKey="equity" stroke={C.orange} dot={false} name="PORTFOLIO EQUITY" strokeWidth={2} />
                  <Brush dataKey="timestamp" height={18} stroke={C.orange} travellerWidth={8}
                    tickFormatter={formatBrushDate} fill={C.bg2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : <div style={S.emptyState}>RUN MULTI-PAIR ENGINE TO SEE PORTFOLIO EQUITY CURVE</div>}
      </Panel>

      <DataTablePanel title="PER-PAIR SUMMARY"
        subtitle="OUT-OF-SAMPLE METRICS FOR EACH SELECTED PAIR RUN"
        rows={multiAnalysis.pair_summaries || []}
        columns={[
          { key: "pair", label: "PAIR" },
          { key: "pvalue", label: "p-VALUE", render: (r) => formatNumber(r.pvalue) },
          { key: "half_life", label: "HALF-LIFE", render: (r) => formatNumber(r.half_life) },
          { key: "entry_z", label: "ENTRY Z", render: (r) => formatNumber(r.entry_z) },
          { key: "exit_z", label: "EXIT Z", render: (r) => formatNumber(r.exit_z) },
          { key: "sharpe", label: "SHARPE", render: (r) => formatNumber(r.sharpe) },
          { key: "total_return", label: "RETURN", render: (r) => formatPercent(r.total_return) },
          { key: "trade_count", label: "TRADES" },
        ]} emptyText="NO PER-PAIR SUMMARY · RUN WALK-FORWARD ENGINE" />
    </div>
  );
}

/* ─── Logs ───────────────────────────────────────────────────────────────── */
function Logs({ trades, setActive }) {
  const [sortBy, setSortBy] = useState("entry_date");
  const [sortAsc, setSortAsc] = useState(false);

  const sorted = useMemo(() => {
    const rows = [...(trades || [])];
    rows.sort((a, b) => compareTradeRows(a, b, sortBy, sortAsc));
    return rows;
  }, [trades, sortBy, sortAsc]);

  const handleSort = (key) => {
    if (sortBy === key) setSortAsc((p) => !p);
    else { setSortBy(key); setSortAsc(true); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel title="COMPLETED TRADE LOG" tag={`${sorted.length} TRADES`}>
        {sorted.length ? (
          <div style={S.tableWrap}>
            <table style={S.table}>
              <thead>
                <tr>
                  {[["pair","PAIR"],["entry_date","ENTRY DATE"],["exit_date","EXIT DATE"],
                    ["side","SIDE"],["trade_pnl","PnL"],["holding_period","HOLDING DAYS"]].map(([key, label]) => (
                    <th key={key} style={S.th}>
                      <button onClick={() => handleSort(key)} style={S.sortBtn}>
                        {label} {sortMark(sortBy, sortAsc, key)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.map((trade, i) => (
                  <tr key={i} style={i % 2 === 0 ? {} : { background: C.bg2 }}>
                    <td style={S.td}>{trade.pair || trade.side || "SINGLE"}</td>
                    <td style={S.td}>{trade.entry_date}</td>
                    <td style={S.td}>{trade.exit_date}</td>
                    <td style={S.td}>
                      <span style={{ color: trade.side === "Long Spread" ? C.green : C.red, fontWeight: 700 }}>
                        {trade.side === "Long Spread" ? "BUY" : "SELL"}
                      </span>
                    </td>
                    <td style={{ ...S.td, color: Number(trade.trade_pnl) >= 0 ? C.green : C.red, fontWeight: 700 }}>
                      {formatNumber(trade.trade_pnl)}
                    </td>
                    <td style={S.td}>{trade.holding_period}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={S.emptyState}>NO TRADES · RUN ANALYSIS TO GENERATE COMPLETED TRADES</div>
        )}
      </Panel>
    </div>
  );
}

/* ─── Shared Components ──────────────────────────────────────────────────── */
function Panel({ title, tag, tagColor, children }) {
  return (
    <div style={S.panel}>
      <div style={S.panelHeader}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={S.panelTitleBar} />
          <span style={S.panelTitle}>{title}</span>
        </div>
        {tag && (
          <span style={{ ...S.tag, color: tagColor || C.orange, borderColor: tagColor || C.orange }}>
            {tag}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function MetricRow({ label, value }) {
  return (
    <div style={S.metricRow}>
      <span style={S.metricLabel}>{label}</span>
      <span style={S.metricValue}>{value ?? "-"}</span>
    </div>
  );
}

function DataTablePanel({ title, subtitle, rows, columns, emptyText }) {
  return (
    <Panel title={title} tag={`${rows.length} ROWS`}>
      <div style={{ color: C.gray3, fontSize: 10, marginBottom: 12 }}>{subtitle}</div>
      {rows.length ? (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead>
              <tr>{columns.map((c) => <th key={c.key} style={S.th}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} style={i % 2 === 0 ? {} : { background: C.bg2 }}>
                  {columns.map((c) => (
                    <td key={c.key} style={S.td}>{c.render ? c.render(row) : row[c.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div style={S.emptyState}>{emptyText}</div>}
    </Panel>
  );
}

function Callout({ tone, text }) {
  const colors = { error: { bg: C.redFaint, border: C.red, color: C.red }, info: { bg: C.orangeFaint, border: C.orange, color: C.orange } };
  const c = colors[tone] || colors.info;
  return (
    <div style={{ background: c.bg, border: `1px solid ${c.border}`, color: c.color,
      padding: "10px 14px", fontSize: 11, marginTop: 10, fontWeight: 600, letterSpacing: "0.04em" }}>
      {text}
    </div>
  );
}

function TradeMarker({ cx, cy, fill, direction }) {
  if (cx == null || cy == null) return null;
  const s = 8;
  const pts = direction === "up"
    ? `${cx},${cy - s} ${cx - s},${cy + s} ${cx + s},${cy + s}`
    : `${cx},${cy + s} ${cx - s},${cy - s} ${cx + s},${cy - s}`;
  return <polygon points={pts} fill={fill} stroke={C.bg0} strokeWidth={1} />;
}

function SpreadChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div style={{ background: C.bg2, border: `1px solid ${C.border}`, padding: "10px 14px", fontFamily: "IBM Plex Mono" }}>
      <div style={{ color: C.orange, fontSize: 11, fontWeight: 700, marginBottom: 6 }}>{row.Date}</div>
      <div style={{ color: C.blue, fontSize: 11 }}>SPREAD: {formatNumber(row.spread)}</div>
      <div style={{ color: C.red, fontSize: 11 }}>Z-SCORE: {formatNumber(row.z)}</div>
      {row.buyMarker != null && <div style={{ color: C.green, fontSize: 11 }}>BUY ENTRY: {formatNumber(row.buyMarker)}</div>}
      {row.sellMarker != null && <div style={{ color: C.red, fontSize: 11 }}>SELL ENTRY: {formatNumber(row.sellMarker)}</div>}
    </div>
  );
}

/* ─── Style Object ───────────────────────────────────────────────────────── */
const mono = "'IBM Plex Mono', 'Courier New', monospace";

const S = {
  shell: { minHeight: "100vh", height: "100vh", display: "flex", background: C.bg0, fontFamily: mono, overflow: "hidden" },
  sidebar: { width: 220, background: C.bg1, borderRight: `1px solid ${C.border}`, padding: "18px 16px", display: "flex", flexDirection: "column", flexShrink: 0 },
  mainWrap: { flex: 1, background: C.bg1, display: "flex", flexDirection: "column", minWidth: 0, overflow: "hidden" },
  main: { flex: "1 1 auto", padding: 20, overflowY: "auto", overflowX: "hidden" },

  brandBlock: { display: "flex", alignItems: "center", gap: 10, marginBottom: 14 },
  brandMark: { width: 40, height: 40, background: C.orange, display: "grid", placeItems: "center", color: C.bg0, fontSize: 12, fontWeight: 800, letterSpacing: 1 },
  brandTitle: { color: C.white, fontSize: 13, fontWeight: 700, letterSpacing: "0.06em" },
  brandSub: { color: C.gray3, fontSize: 9, marginTop: 3, letterSpacing: "0.1em" },
  divider: { height: 1, background: C.border, margin: "0 -16px" },
  dot: { display: "inline-block", width: 7, height: 7, borderRadius: "50%", background: C.green },
  statusRow: { display: "flex", alignItems: "center", gap: 8, marginTop: 4 },
  navItem: { width: "100%", textAlign: "left", padding: "9px 10px", background: "transparent", border: `1px solid transparent`, color: C.gray2, cursor: "pointer", fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", display: "flex", alignItems: "center", gap: 10, fontFamily: mono },
  navItemActive: { background: C.orangeFaint, border: `1px solid ${C.orange}`, color: C.white },

  topbar: { position: "sticky", top: 0, zIndex: 20, background: C.bg2, borderBottom: `1px solid ${C.border}`, padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" },
  topbarBreadcrumb: { background: C.orange, color: C.bg0, padding: "4px 10px", fontSize: 12, fontWeight: 800, letterSpacing: "0.1em" },
  pageTitle: { margin: 0, fontSize: 16, color: C.white, fontWeight: 700, letterSpacing: "0.08em" },
  pageSub: { marginTop: 4, color: C.gray3, fontSize: 9, letterSpacing: "0.12em" },
  topbarRight: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" },
  liveBadge: { display: "flex", alignItems: "center", gap: 6, color: C.green, fontSize: 11, fontWeight: 700, border: `1px solid ${C.green}`, padding: "4px 10px", letterSpacing: "0.1em" },

  statChip: { padding: "8px 14px", background: C.bg3, border: `1px solid ${C.border}`, minWidth: 100 },

  panel: { background: C.bg2, border: `1px solid ${C.border}`, padding: "16px 18px", marginBottom: 0 },
  panelHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap" },
  panelTitleBar: { width: 3, height: 16, background: C.orange },
  panelTitle: { color: C.white, fontSize: 12, fontWeight: 700, letterSpacing: "0.12em" },

  tag: { fontSize: 9, fontWeight: 700, letterSpacing: "0.14em", color: C.orange, border: `1px solid ${C.orange}`, padding: "3px 8px" },

  kpiStrip: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 2, marginBottom: 0 },
  kpiCard: { background: C.bg3, border: `1px solid ${C.border}`, padding: "14px 16px", borderTop: `2px solid ${C.border}` },
  kpiLabel: { color: C.gray3, fontSize: 9, letterSpacing: "0.14em", marginBottom: 8 },
  kpiValue: { fontSize: 22, fontWeight: 700 },

  grid2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 },

  scoreRing: { width: 80, height: 80, border: "3px solid", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" },

  metricRow: { display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderBottom: `1px solid ${C.border}` },
  metricLabel: { color: C.gray2, fontSize: 11, letterSpacing: "0.08em" },
  metricValue: { color: C.white, fontWeight: 700, fontSize: 12 },

  fieldLabel: { color: C.gray3, fontSize: 9, letterSpacing: "0.14em", marginBottom: 6, fontWeight: 600 },

  input: { width: "100%", padding: "9px 12px", background: C.bg3, border: `1px solid ${C.borderHi}`, color: C.white, fontSize: 12, outline: "none", fontFamily: mono, boxSizing: "border-box" },
  select: { width: "100%", padding: "9px 12px", background: C.bg3, border: `1px solid ${C.borderHi}`, color: C.white, fontSize: 12, outline: "none", fontFamily: mono, cursor: "pointer", boxSizing: "border-box" },
  textarea: { width: "100%", padding: "9px 12px", background: C.bg3, border: `1px solid ${C.borderHi}`, color: C.white, fontSize: 12, outline: "none", fontFamily: mono, resize: "vertical", boxSizing: "border-box" },
  slider: { width: "100%", accentColor: C.orange, cursor: "pointer", marginTop: 8 },

  btnPrimary: { background: `linear-gradient(90deg, #1a1a1a, #2a2a2a)`, border: `1px solid ${C.orange}`, color: C.orange, fontWeight: 700, fontSize: 11, padding: "10px 18px", cursor: "pointer", letterSpacing: "0.1em", fontFamily: mono },
  btnSecondary: { background: "transparent", border: `1px solid ${C.borderHi}`, color: C.gray1, fontWeight: 700, fontSize: 10, padding: "8px 14px", cursor: "pointer", letterSpacing: "0.1em", fontFamily: mono },

  tabBtn: { background: "transparent", border: `1px solid ${C.border}`, color: C.gray2, padding: "8px 16px", cursor: "pointer", fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", fontFamily: mono },
  tabBtnActive: { background: C.orangeFaint, border: `1px solid ${C.orange}`, color: C.orange },

  togglePill: { display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 12px", border: `1px solid ${C.border}`, background: C.bg3, color: C.gray1, fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", cursor: "pointer" },

  inlineStat: { display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", background: C.bg3, border: `1px solid ${C.border}` },
  inlineLabel: { color: C.gray3, fontSize: 9, letterSpacing: "0.12em" },
  inlineVal: { color: C.orange, fontWeight: 700, fontSize: 12 },

  dropZone: { border: `1px dashed ${C.borderHi}`, padding: 40, textAlign: "center", cursor: "pointer", background: C.bg3 },

  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 11, fontFamily: mono },
  th: { textAlign: "left", padding: "8px 12px", borderBottom: `1px solid ${C.border}`, color: C.gray2, background: C.bg3, fontSize: 9, letterSpacing: "0.14em", fontWeight: 700 },
  td: { padding: "8px 12px", borderBottom: `1px solid ${C.border}`, color: C.gray1, fontSize: 11 },
  sortBtn: { all: "unset", cursor: "pointer", color: C.gray2, fontSize: 9, fontWeight: 700, letterSpacing: "0.14em", fontFamily: mono },

  noteBox: { background: C.bg3, border: `1px dashed ${C.gray4}`, color: C.gray3, padding: "10px 14px", fontSize: 10, lineHeight: 1.6, letterSpacing: "0.06em" },
  emptyState: { background: C.bg3, border: `1px dashed ${C.border}`, color: C.gray3, padding: 20, textAlign: "center", fontSize: 11, letterSpacing: "0.1em" },
  workflowList: { listStyle: "none", margin: 0, padding: 0 },
};

/* ─── Pure helpers (unchanged) ───────────────────────────────────────────── */
function ensurePnL(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const hasBackendPnL = rows.every((r) => Number.isFinite(Number(r.pnl)));
  if (hasBackendPnL) {
    return rows.map((r) => ({ ...r, timestamp: parseDateValue(r.Date), pnl: Number(r.pnl), spread: toNumberOrNull(r.spread), z: toNumberOrNull(r.z), signal: Number(r.signal ?? 0), position: Number(r.position ?? 0) }));
  }
  let position = 0, cum = 0;
  return rows.map((r, i) => {
    const signal = Number(r.signal ?? 0);
    if (signal === 1) position = 1; else if (signal === -1) position = -1;
    if (i > 0) cum += position * (Number(r.spread ?? 0) - Number(rows[i - 1].spread ?? 0));
    return { ...r, timestamp: parseDateValue(r.Date), pnl: Number(cum.toFixed(6)), spread: toNumberOrNull(r.spread), z: toNumberOrNull(r.z), signal, position };
  });
}
function addSignalMarkers(rows) { return rows.map((r) => ({ ...r, buyMarker: Number(r.signal ?? 0) === 1 ? r.spread : null, sellMarker: Number(r.signal ?? 0) === -1 ? r.spread : null })); }
function calcRisk(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return { sharpeRaw: null, maxDrawdownRaw: null };
  const pnls = rows.map((r) => Number(r.pnl ?? 0));
  const deltas = pnls.slice(1).map((v, i) => v - pnls[i]);
  let sharpe = null;
  if (deltas.length > 1) { const mean = deltas.reduce((s, v) => s + v, 0) / deltas.length; const std = Math.sqrt(deltas.reduce((s, v) => s + (v - mean) ** 2, 0) / deltas.length); sharpe = std === 0 ? 0 : (mean / std) * Math.sqrt(252); }
  let peak = pnls[0], maxDrawdown = 0;
  pnls.forEach((p) => { if (p > peak) peak = p; if (p - peak < maxDrawdown) maxDrawdown = p - peak; });
  return { sharpeRaw: sharpe, maxDrawdownRaw: maxDrawdown };
}
function getPValueColor(pvalue) {
  const numeric = Number(pvalue);
  if (!Number.isFinite(numeric)) return C.gray2;
  if (numeric <= 0.05) return C.green;
  if (numeric <= 0.10) return C.yellow;
  if (numeric <= 0.20) return C.orange;
  return C.red;
}
function buildPairHealth(pvalue, stats) {
  const numericP = Number(pvalue);
  const hasPValue = Number.isFinite(numericP);
  const pC = !hasPValue ? 0 : clamp((0.2 - numericP) / 0.2, 0, 1) * 45;
  const sC = clamp((Number(stats.sharpe ?? 0) + 1) / 3, 0, 1) * 20;
  const wC = clamp(Number(stats.winRate ?? 0), 0, 1) * 20;
  const tC = clamp(Number(stats.trades ?? 0) / 12, 0, 1) * 15;
  const score = Math.round(pC + sC + wC + tC);
  if (!hasPValue) {
    return {
      score,
      cointegrated: false,
      status: "NO TEST",
      tagColor: C.gray2,
      recommendation: "Run analysis",
      reason: "Load more history and run the analysis before judging mean reversion.",
    };
  }

  if (numericP <= 0.05) {
    const recommendation = score >= 75 ? "Strong" : score >= 60 ? "Tradable" : "Promising";
    return {
      score,
      cointegrated: true,
      status: "PASS 5% SCREEN",
      tagColor: C.green,
      recommendation,
      reason: `The pair passes the strict 5% cointegration screen. Mean reversion looks statistically supported on this sample.`,
    };
  }

  if (numericP <= 0.10) {
    const recommendation = score >= 60 ? "Research" : "Watchlist";
    return {
      score,
      cointegrated: true,
      status: "PASS 10% SCREEN",
      tagColor: C.yellow,
      recommendation,
      reason: "This pair is borderline: it passes a looser 10% discovery screen but not the stricter 5% cut. Use a longer 3y-5y sample and inspect spread stability before sizing up.",
    };
  }

  if (numericP <= 0.20) {
    return {
      score,
      cointegrated: false,
      status: "WINDOW-SENSITIVE",
      tagColor: C.orange,
      recommendation: "Investigate",
      reason: "This sample is only weakly supportive. Try a longer history, same-sector peers, and compare the result across multiple windows before rejecting the pair.",
    };
  }

  return {
    score,
    cointegrated: false,
    status: "NOT COINTEGRATED",
    tagColor: C.red,
    recommendation: "Weak",
    reason: "This sample does not show strong statistical cointegration. Try a 3y-5y window or a different pair before treating it as a mean-reversion candidate.",
  };
}
function addPriceOverlay(rows) {
  if (!rows.length) return [];
  const baseA = Number(rows[0]?.A ?? 0) || 1, baseB = Number(rows[0]?.B ?? 0) || 1;
  return rows.map((r) => ({ ...r, A_norm: (Number(r.A ?? 0) / baseA) * 100, B_norm: (Number(r.B ?? 0) / baseB) * 100, timestamp: r.timestamp ?? parseDateValue(r.Date) }));
}
function ensurePortfolioRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  return rows.map((r) => ({ ...r, timestamp: parseDateValue(r.Date), equity: toNumberOrNull(r.equity) }));
}
function joinPair(v) { return Array.isArray(v) ? v.join(" / ") : v || "-"; }
function sortRowsByDate(rows) { return [...rows].sort((a, b) => parseDateValue(a.Date) - parseDateValue(b.Date)); }
function compareTradeRows(a, b, key, asc) {
  let r = 0;
  if (key === "entry_date" || key === "exit_date") r = parseDateValue(a[key]) - parseDateValue(b[key]);
  else if (key === "pair" || key === "side") r = String(a[key] ?? "").localeCompare(String(b[key] ?? ""));
  else r = Number(a[key] ?? 0) - Number(b[key] ?? 0);
  return asc ? r : -r;
}
function parseDateValue(v) {
  if (!v) return 0;
  const p = Date.parse(v);
  if (!Number.isNaN(p)) return p;
  const parts = String(v).split(/[/-]/).map((x) => x.trim());
  if (parts.length !== 3) return 0;
  const [f, s, t] = parts;
  if (f.length === 4) { const ts = Date.parse(`${f}-${s.padStart(2,"0")}-${t.padStart(2,"0")}`); return Number.isNaN(ts) ? 0 : ts; }
  const yr = t.length === 2 ? `20${t}` : t;
  const ts2 = Date.parse(`${yr}-${s.padStart(2,"0")}-${f.padStart(2,"0")}`);
  return Number.isNaN(ts2) ? 0 : ts2;
}
function signalText(s) { if (Number(s) === 1) return "BUY"; if (Number(s) === -1) return "SELL"; return "HOLD"; }
function toNumberOrNull(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function clamp(v, min, max) { return Math.min(Math.max(v, min), max); }
function formatNumber(v) { if (v === undefined || v === null || Number.isNaN(Number(v))) return "-"; return Number(v).toFixed(4); }
function formatPercent(v) { if (v === undefined || v === null || Number.isNaN(Number(v))) return "-"; return `${(Number(v) * 100).toFixed(1)}%`; }
function formatRatio(v) { if (v === undefined || v === null) return "-"; if (v === Infinity) return "∞"; return formatNumber(v); }
function formatTooltipValue(v) { if (v === undefined || v === null || Number.isNaN(Number(v))) return "-"; return Number(v).toFixed(4); }
function formatAxisDate(v) { if (!v) return ""; return new Date(v).toLocaleDateString("en-CA", { month: "short", day: "2-digit" }); }
function formatBrushDate(v) { if (!v) return ""; return new Date(v).toLocaleDateString("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }); }
function formatTooltipDate(v) { if (!v) return ""; return new Date(v).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "2-digit" }); }
function sortMark(sortBy, sortAsc, key) { if (sortBy !== key) return ""; return sortAsc ? "▲" : "▼"; }
