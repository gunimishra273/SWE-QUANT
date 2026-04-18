import { useMemo, useState } from "react";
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

const EMPTY_ANALYSIS = {
  alpha: null,
  beta: null,
  pvalue: null,
  metrics: null,
  trades: [],
};

export default function App() {
  const [active, setActive] = useState("dashboard");
  const [data, setData] = useState([]);
  const [result, setResult] = useState([]);
  const [analysis, setAnalysis] = useState(EMPTY_ANALYSIS);
  const [loading, setLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [threshold, setThreshold] = useState(1.0);

  const [source, setSource] = useState("csv");
  const [ticker1, setTicker1] = useState("RELIANCE.NS");
  const [ticker2, setTicker2] = useState("ONGC.NS");
  const [period, setPeriod] = useState("1y");
  const [interval, setIntervalValue] = useState("1d");

  const [rollingZEnabled, setRollingZEnabled] = useState(false);
  const [rollingWindow, setRollingWindow] = useState(20);

  const sortedResult = useMemo(() => sortRowsByDate(result), [result]);
  const enriched = useMemo(() => ensurePnL(sortedResult), [sortedResult]);
  const overlayRows = useMemo(() => addPriceOverlay(enriched), [enriched]);

  const stats = useMemo(() => {
    const metrics = analysis.metrics ?? {};
    const fallbackRisk = calcRisk(enriched);
    const buySignals = enriched.filter((row) => Number(row.signal) === 1).length;
    const sellSignals = enriched.filter((row) => Number(row.signal) === -1).length;

    return {
      finalPnl: metrics.final_pnl ?? enriched.at(-1)?.pnl ?? null,
      trades: metrics.total_trades ?? analysis.trades.length,
      buySignals,
      sellSignals,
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
    <div style={styles.shell}>
      <Sidebar active={active} setActive={setActive} />

      <div style={styles.mainWrap}>
        <Topbar
          active={active}
          setActive={setActive}
          dataCount={data.length}
          resultCount={result.length}
        />

        <div style={styles.main}>
          {active === "dashboard" && (
            <Dashboard
              data={data}
              stats={stats}
              threshold={threshold}
              setThreshold={setThreshold}
              pvalue={analysis.pvalue}
              beta={analysis.beta}
              pairHealth={pairHealth}
            />
          )}

          {active === "upload" && (
            <Upload
              data={data}
              setData={setData}
              setResult={setResult}
              setAnalysis={setAnalysis}
              setAnalysisError={setAnalysisError}
              source={source}
              setSource={setSource}
              ticker1={ticker1}
              setTicker1={setTicker1}
              ticker2={ticker2}
              setTicker2={setTicker2}
              period={period}
              setPeriod={setPeriod}
              interval={interval}
              setIntervalValue={setIntervalValue}
            />
          )}

          {active === "analysis" && (
            <Analysis
              data={data}
              enriched={enriched}
              overlayRows={overlayRows}
              setResult={setResult}
              setAnalysis={setAnalysis}
              loading={loading}
              setLoading={setLoading}
              threshold={threshold}
              rollingZEnabled={rollingZEnabled}
              setRollingZEnabled={setRollingZEnabled}
              rollingWindow={rollingWindow}
              setRollingWindow={setRollingWindow}
              ticker1={ticker1}
              ticker2={ticker2}
              analysis={analysis}
              analysisError={analysisError}
              setAnalysisError={setAnalysisError}
              pairHealth={pairHealth}
            />
          )}

          {active === "backtest" && (
            <Backtest
              enriched={enriched}
              stats={stats}
              pvalue={analysis.pvalue}
              beta={analysis.beta}
            />
          )}

          {active === "logs" && (
            <Logs trades={analysis.trades} setActive={setActive} />
          )}
        </div>
      </div>
    </div>
  );
}

function Sidebar({ active, setActive }) {
  const items = [
    { id: "dashboard", label: "Overview" },
    { id: "upload", label: "Upload Data" },
    { id: "analysis", label: "Analysis" },
    { id: "backtest", label: "Backtest" },
    { id: "logs", label: "Trade Logs" },
  ];

  return (
    <aside style={styles.sidebar}>
      <div style={styles.brandBlock}>
        <div style={styles.brandMark}>Q</div>
        <div>
          <div style={styles.brandTitle}>Quant Desk</div>
          <div style={styles.brandSub}>Pairs Trading Platform</div>
        </div>
      </div>

      <div style={styles.navLabel}>Navigation</div>

      <div style={{ display: "grid", gap: 8 }}>
        {items.map((item) => (
          <button
            key={item.id}
            onClick={() => setActive(item.id)}
            style={{
              ...styles.navItem,
              ...(active === item.id ? styles.navItemActive : {}),
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div style={styles.sidebarFooter}>
        <div style={styles.smallMuted}>Status</div>
        <div style={styles.livePill}>Backend Connected</div>
      </div>
    </aside>
  );
}

function Topbar({ active, dataCount, resultCount, setActive }) {
  const titleMap = {
    dashboard: "Overview",
    upload: "Upload Data",
    analysis: "Analysis",
    backtest: "Backtest",
    logs: "Trade Logs",
  };

  return (
    <header style={styles.topbar}>
      <div>
        <h1 style={styles.pageTitle}>{titleMap[active]}</h1>
        <div style={styles.pageSub}>
          Upload CSV, run pair trading, inspect signals, and review performance.
        </div>
      </div>

      <div style={styles.topbarRight}>
        {active !== "dashboard" && (
          <button onClick={() => setActive("dashboard")} style={styles.backButton}>
            Back to Overview
          </button>
        )}

        <MiniStat label="Raw rows" value={dataCount} />
        <MiniStat label="Result rows" value={resultCount} />
      </div>
    </header>
  );
}

function MiniStat({ label, value }) {
  return (
    <div style={styles.miniStat}>
      <div style={styles.smallMuted}>{label}</div>
      <div style={styles.miniStatValue}>{value}</div>
    </div>
  );
}

function Dashboard({ data, stats, threshold, setThreshold, pvalue, beta, pairHealth }) {
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={styles.kpiGrid}>
        <KpiCard title="Uploaded Rows" value={data.length || 0} hint="CSV preview loaded" />
        <KpiCard title="Cointegration p-value" value={formatNumber(pvalue)} hint="Lower is better" />
        <KpiCard title="Beta" value={formatNumber(beta)} hint="OLS hedge ratio" />
        <KpiCard title="Final PnL" value={formatNumber(stats.finalPnl)} hint="Net of trade costs" />
        <KpiCard title="Trades" value={stats.trades || 0} hint="Completed round trips" />
        <KpiCard title="Win Rate" value={formatPercent(stats.winRate)} hint="Winning trades" />
        <KpiCard title="Sharpe" value={formatNumber(stats.sharpe)} hint="Risk-adjusted return" />
        <KpiCard
          title="Max Drawdown"
          value={formatNumber(stats.maxDrawdown)}
          hint="Worst peak-to-trough"
        />
      </section>

      <section style={styles.grid2}>
        <div style={styles.panel}>
          <div style={styles.panelHeader}>
            <div>
              <div style={styles.panelTitle}>Strategy Controls</div>
              <div style={styles.panelSub}>
                Adjust the entry threshold before running analysis.
              </div>
            </div>
            <div style={styles.badgeNeutral}>Pairs Trading</div>
          </div>

          <div style={styles.controlRow}>
            <label style={styles.controlLabel}>
              Z-score threshold
              <input
                type="range"
                min="0.5"
                max="3"
                step="0.1"
                value={threshold}
                onChange={(event) => setThreshold(Number(event.target.value))}
                style={styles.slider}
              />
            </label>

            <div style={styles.controlValueBox}>
              <div style={styles.smallMuted}>Current threshold</div>
              <div style={styles.controlValue}>{threshold.toFixed(1)}</div>
              <div style={styles.controlHint}>Exit at {Math.max(threshold / 4, 0.1).toFixed(2)}</div>
            </div>
          </div>
        </div>

        <PairHealthCard pairHealth={pairHealth} />
      </section>

      <section style={styles.grid2}>
        <div style={styles.panel}>
          <div style={styles.panelHeader}>
            <div>
              <div style={styles.panelTitle}>Workflow</div>
              <div style={styles.panelSub}>
                Upload CSV, analyze pair, review signals, and inspect backtest.
              </div>
            </div>
          </div>

          <ol style={styles.workflowList}>
            <li>Upload a CSV with columns Date, A, B</li>
            <li>Or load market data from Yahoo Finance</li>
            <li>Run analysis to estimate alpha, beta, spread, and z-score</li>
            <li>Review BUY and SELL entries on the chart</li>
            <li>Inspect trade log and performance metrics</li>
          </ol>
        </div>

        <div style={styles.panel}>
          <div style={styles.panelHeader}>
            <div>
              <div style={styles.panelTitle}>Signals Summary</div>
              <div style={styles.panelSub}>Latest output from the strategy engine.</div>
            </div>
          </div>

          <div style={styles.signalSummary}>
            <SignalCard label="BUY" count={stats.buySignals} tone="green" />
            <SignalCard label="SELL" count={stats.sellSignals} tone="red" />
          </div>

          <div style={styles.noteBox}>
            Run the Analysis tab after uploading data to refresh the pair diagnostics and
            completed trade log.
          </div>
        </div>
      </section>
    </div>
  );
}

function KpiCard({ title, value, hint }) {
  return (
    <div style={styles.kpiCard}>
      <div style={styles.smallMuted}>{title}</div>
      <div style={styles.kpiValue}>{value ?? "-"}</div>
      <div style={styles.kpiHint}>{hint}</div>
    </div>
  );
}

function SignalCard({ label, count, tone }) {
  return (
    <div
      style={{
        ...styles.signalCard,
        borderColor: tone === "green" ? "#bbf7d0" : "#fecaca",
        background: tone === "green" ? "#f0fdf4" : "#fef2f2",
      }}
    >
      <div
        style={{
          ...styles.signalPill,
          background: tone === "green" ? "#16a34a" : "#dc2626",
        }}
      >
        {label}
      </div>
      <div style={styles.signalCount}>{count}</div>
    </div>
  );
}

function PairHealthCard({ pairHealth }) {
  return (
    <div style={styles.panel}>
      <div style={styles.panelHeader}>
        <div>
          <div style={styles.panelTitle}>Pair Health</div>
          <div style={styles.panelSub}>Cointegration and tradability summary.</div>
        </div>
        <div
          style={{
            ...styles.badgeNeutral,
            background: pairHealth.cointegrated ? "#ecfdf5" : "#fef2f2",
            color: pairHealth.cointegrated ? "#047857" : "#b91c1c",
          }}
        >
          {pairHealth.cointegrated ? "Cointegrated" : "Not Cointegrated"}
        </div>
      </div>

      <div style={styles.healthScore}>
        <div style={styles.healthRing}>{pairHealth.score}</div>
        <div style={{ display: "grid", gap: 10 }}>
          <div>
            <div style={styles.smallMuted}>Tradability score</div>
            <div style={styles.healthText}>{pairHealth.score}/100</div>
          </div>
          <div>
            <div style={styles.smallMuted}>Recommendation</div>
            <div style={styles.healthText}>{pairHealth.recommendation}</div>
          </div>
        </div>
      </div>

      <div style={styles.noteBox}>{pairHealth.reason}</div>
    </div>
  );
}

function Upload({
  data,
  setData,
  setResult,
  setAnalysis,
  setAnalysisError,
  source,
  setSource,
  ticker1,
  setTicker1,
  ticker2,
  setTicker2,
  period,
  setPeriod,
  interval,
  setIntervalValue,
}) {
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const resetAnalysisState = () => {
    setResult([]);
    setAnalysis(EMPTY_ANALYSIS);
    setAnalysisError("");
  };

  const handleCsvFile = (file) => {
    if (!file) {
      return;
    }

    setError("");
    setLoading(true);
    setFileName(file.name);

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (parsed) => {
        try {
          const cleanRows = (parsed.data || [])
            .filter((row) => row && row.Date && row.A !== undefined && row.B !== undefined)
            .map((row) => ({
              Date: row.Date,
              A: Number(row.A),
              B: Number(row.B),
            }))
            .filter((row) => Number.isFinite(row.A) && Number.isFinite(row.B));

          setData(cleanRows);
          resetAnalysisState();
        } catch {
          setError("Could not parse CSV.");
        } finally {
          setLoading(false);
        }
      },
      error: () => {
        setError("Could not read CSV file.");
        setLoading(false);
      },
    });
  };

  const handleCsvDrop = (event) => {
    event.preventDefault();
    handleCsvFile(event.dataTransfer.files[0]);
  };

  const loadFromYahoo = async () => {
    setError("");
    setLoading(true);

    try {
      const params = new URLSearchParams({
        ticker1,
        ticker2,
        period,
        interval,
      });

      const response = await fetch(`http://127.0.0.1:8000/fetch-data?${params.toString()}`);
      const json = await response.json();

      if (!response.ok || !json.success) {
        setError(json.detail || json.error || "Yahoo Finance fetch failed.");
        return;
      }

      setData(json.data || []);
      resetAnalysisState();
      setFileName(`${ticker1} vs ${ticker2}`);
    } catch (errorObject) {
      console.error(errorObject);
      setError("Yahoo Finance fetch failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Upload Data</div>
            <div style={styles.panelSub}>
              Choose CSV or fetch live market data from Yahoo Finance.
            </div>
          </div>
          <div style={styles.badgeNeutral}>Data Source</div>
        </div>

        <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
          <button
            onClick={() => setSource("csv")}
            style={{
              ...styles.backButton,
              background: source === "csv" ? "#2563eb" : "#fff",
              color: source === "csv" ? "#fff" : "#0f172a",
              border: source === "csv" ? "1px solid #2563eb" : "1px solid #cbd5e1",
            }}
          >
            CSV
          </button>
          <button
            onClick={() => setSource("yahoo")}
            style={{
              ...styles.backButton,
              background: source === "yahoo" ? "#2563eb" : "#fff",
              color: source === "yahoo" ? "#fff" : "#0f172a",
              border: source === "yahoo" ? "1px solid #2563eb" : "1px solid #cbd5e1",
            }}
          >
            Yahoo Finance
          </button>
        </div>

        {source === "csv" ? (
          <div
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleCsvDrop}
            onClick={() => document.getElementById("fileInput")?.click()}
            style={styles.dropZone}
          >
            <p style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>Click or drag CSV here</p>
            <p style={{ color: "#64748b", marginTop: 8 }}>Supported columns: Date, A, B</p>

            {loading && <p style={{ marginTop: 12 }}>Parsing file...</p>}
            {fileName && !loading && (
              <p style={{ marginTop: 12, fontWeight: 600 }}>{fileName}</p>
            )}
            {error && <Callout tone="error" text={error} compact />}

            <input
              id="fileInput"
              type="file"
              accept=".csv"
              onChange={(event) => handleCsvFile(event.target.files?.[0])}
              style={{ display: "none" }}
            />
          </div>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            <input
              value={ticker1}
              onChange={(event) => setTicker1(event.target.value)}
              placeholder="Ticker 1 (e.g. RELIANCE.NS)"
              style={styles.textInput}
            />
            <input
              value={ticker2}
              onChange={(event) => setTicker2(event.target.value)}
              placeholder="Ticker 2 (e.g. ONGC.NS)"
              style={styles.textInput}
            />

            <div style={styles.formGrid}>
              <select
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
                style={styles.textInput}
              >
                <option value="1mo">1mo</option>
                <option value="3mo">3mo</option>
                <option value="6mo">6mo</option>
                <option value="1y">1y</option>
                <option value="2y">2y</option>
                <option value="3y">3y</option>
                <option value="5y">5y</option>
                <option value="10y">10y</option>
                <option value="max">max</option>
              </select>

              <select
                value={interval}
                onChange={(event) => setIntervalValue(event.target.value)}
                style={styles.textInput}
              >
                <option value="1d">1d</option>
                <option value="1wk">1wk</option>
                <option value="1mo">1mo</option>
              </select>
            </div>

            <button onClick={loadFromYahoo} style={styles.primaryButton} disabled={loading}>
              {loading ? "Fetching..." : "Load from Yahoo Finance"}
            </button>

            {error && <Callout tone="error" text={error} compact />}
          </div>
        )}
      </section>

      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Preview</div>
            <div style={styles.panelSub}>First few cleaned rows from the uploaded data.</div>
          </div>
          <div style={styles.badgeNeutral}>{data.length} rows</div>
        </div>

        {data.length ? (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Date</th>
                  <th style={styles.th}>A</th>
                  <th style={styles.th}>B</th>
                </tr>
              </thead>
              <tbody>
                {data.slice(0, 6).map((row, index) => (
                  <tr key={`${row.Date}-${index}`}>
                    <td style={styles.td}>{row.Date}</td>
                    <td style={styles.td}>{formatNumber(row.A)}</td>
                    <td style={styles.td}>{formatNumber(row.B)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={styles.emptyState}>No data loaded yet.</div>
        )}
      </section>
    </div>
  );
}

function Analysis({
  data,
  enriched,
  overlayRows,
  setResult,
  setAnalysis,
  loading,
  setLoading,
  threshold,
  rollingZEnabled,
  setRollingZEnabled,
  rollingWindow,
  setRollingWindow,
  ticker1,
  ticker2,
  analysis,
  analysisError,
  setAnalysisError,
  pairHealth,
}) {
  const latest = enriched.at(-1);
  const chartRows = useMemo(() => addSignalMarkers(enriched), [enriched]);

  const runAnalysis = async () => {
    if (!data.length) {
      setAnalysisError("Upload or fetch pair data before running analysis.");
      return;
    }

    setLoading(true);
    setAnalysisError("");

    try {
      const params = new URLSearchParams({
        entry_threshold: threshold.toFixed(2),
        exit_threshold: Math.max(threshold / 4, 0.1).toFixed(2),
        stop_loss: (threshold + 1).toFixed(2),
      });

      if (rollingZEnabled) {
        params.set("rolling_window", String(Math.max(5, Number(rollingWindow) || 20)));
      }

      const response = await fetch(`http://127.0.0.1:8000/analyze?${params.toString()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const json = await response.json();

      if (!response.ok || !json.success) {
        setAnalysisError(json.detail || json.error || "Analysis failed.");
        return;
      }

      setResult(json.data || []);
      setAnalysis({
        alpha: json.alpha ?? null,
        beta: json.beta ?? null,
        pvalue: json.pvalue ?? null,
        metrics: json.metrics ?? null,
        trades: json.trades ?? [],
      });
    } catch (errorObject) {
      console.error(errorObject);
      setAnalysisError("Backend not reachable.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Analysis Engine</div>
            <div style={styles.panelSub}>
              Entry {threshold.toFixed(2)}, exit {Math.max(threshold / 4, 0.1).toFixed(2)},
              stop {String((threshold + 1).toFixed(2))}. Re-run after changing rolling
              settings.
            </div>
          </div>

          <button
            onClick={runAnalysis}
            disabled={loading}
            style={{
              ...styles.primaryButton,
              opacity: loading ? 0.7 : 1,
              cursor: loading ? "not-allowed" : "pointer",
            }}
          >
            {loading ? "Running..." : "Run Pair Trading"}
          </button>
        </div>

        <div style={styles.analysisControls}>
          <label style={styles.switchPill}>
            <input
              type="checkbox"
              checked={rollingZEnabled}
              onChange={(event) => setRollingZEnabled(event.target.checked)}
            />
            Rolling z-score
          </label>

          <label style={styles.windowPill}>
            Window
            <input
              type="number"
              min="5"
              max="120"
              step="1"
              value={rollingWindow}
              onChange={(event) =>
                setRollingWindow(Math.max(5, Number(event.target.value) || 20))
              }
              style={styles.windowInput}
              disabled={!rollingZEnabled}
            />
          </label>

          <div style={styles.badgeNeutral}>
            {rollingZEnabled ? `Rolling window ${rollingWindow}` : "Static z-score"}
          </div>
        </div>

        <div style={styles.analysisStats}>
          <StatPill label="Rows" value={enriched.length || 0} />
          <StatPill label="Alpha" value={formatNumber(analysis.alpha)} />
          <StatPill label="Beta" value={formatNumber(analysis.beta)} />
          <StatPill label="p-value" value={formatNumber(analysis.pvalue)} />
          <StatPill label="Last Signal" value={signalText(latest?.signal)} />
          <StatPill label="Final PnL" value={formatNumber(analysis.metrics?.final_pnl)} />
        </div>

        {loading && <Callout tone="info" text="Running cointegration test and backtest..." />}
        {analysisError && <Callout tone="error" text={analysisError} />}
      </section>

      <section style={styles.grid2}>
        <PairHealthCard pairHealth={pairHealth} />

        <div style={styles.panel}>
          <div style={styles.panelHeader}>
            <div>
              <div style={styles.panelTitle}>Backtest Diagnostics</div>
              <div style={styles.panelSub}>Backend-generated summary statistics.</div>
            </div>
          </div>

          <div style={styles.metricList}>
            <MetricRow label="Final PnL" value={formatNumber(analysis.metrics?.final_pnl)} />
            <MetricRow label="Trades" value={analysis.metrics?.total_trades ?? 0} />
            <MetricRow label="Win Rate" value={formatPercent(analysis.metrics?.win_rate)} />
            <MetricRow label="Sharpe" value={formatNumber(analysis.metrics?.sharpe)} />
            <MetricRow
              label="Max Drawdown"
              value={formatNumber(analysis.metrics?.max_drawdown)}
            />
            <MetricRow
              label="Profit Factor"
              value={formatRatio(analysis.metrics?.profit_factor)}
            />
          </div>
        </div>
      </section>

      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Spread and Z-score</div>
            <div style={styles.panelSub}>
              Blue is the spread, red is the z-score, and triangles mark entry timestamps only.
            </div>
          </div>
        </div>

        {chartRows.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 1000, height: 420 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    dataKey="timestamp"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={formatAxisDate}
                    minTickGap={32}
                    scale="time"
                  />
                  <YAxis yAxisId="spread" domain={["auto", "auto"]} stroke="#2563eb" />
                  <YAxis
                    yAxisId="z"
                    orientation="right"
                    domain={["auto", "auto"]}
                    stroke="#dc2626"
                  />
                  <Tooltip cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }} content={<SpreadChartTooltip />} />
                  <ReferenceLine yAxisId="z" y={0} stroke="#94a3b8" strokeDasharray="4 4" />
                  <ReferenceLine
                    yAxisId="z"
                    y={threshold}
                    stroke="#dc2626"
                    strokeDasharray="4 4"
                  />
                  <ReferenceLine
                    yAxisId="z"
                    y={-threshold}
                    stroke="#16a34a"
                    strokeDasharray="4 4"
                  />
                  <Line
                    yAxisId="spread"
                    type="monotone"
                    dataKey="spread"
                    stroke="#2563eb"
                    dot={false}
                    activeDot={{ r: 6 }}
                    name="Spread"
                  />
                  <Line
                    yAxisId="z"
                    type="monotone"
                    dataKey="z"
                    stroke="#dc2626"
                    dot={false}
                    activeDot={{ r: 6 }}
                    name={rollingZEnabled ? `Rolling Z (${rollingWindow})` : "Z-score"}
                  />
                  <Scatter
                    yAxisId="spread"
                    dataKey="buyMarker"
                    fill="#16a34a"
                    shape={<TradeMarker direction="up" />}
                    name="BUY entry"
                  />
                  <Scatter
                    yAxisId="spread"
                    dataKey="sellMarker"
                    fill="#dc2626"
                    shape={<TradeMarker direction="down" />}
                    name="SELL entry"
                  />
                  <Brush
                    dataKey="timestamp"
                    height={20}
                    stroke="#2563eb"
                    travellerWidth={10}
                    tickFormatter={formatBrushDate}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={styles.emptyState}>Run analysis to see the spread and z-score chart.</div>
        )}
      </section>

      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Price Overlay</div>
            <div style={styles.panelSub}>
              {ticker1} and {ticker2} rebased to 100 on the first visible row.
            </div>
          </div>
          <div style={styles.badgeNeutral}>Relative performance</div>
        </div>

        {overlayRows.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 1000, height: 320 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={overlayRows}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    dataKey="timestamp"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={formatAxisDate}
                    minTickGap={32}
                    scale="time"
                  />
                  <YAxis domain={["auto", "auto"]} />
                  <Tooltip
                    cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }}
                    formatter={(value, name) => [formatTooltipValue(value), name]}
                    labelFormatter={formatTooltipDate}
                  />
                  <Line
                    type="monotone"
                    dataKey="A_norm"
                    stroke="#2563eb"
                    dot={false}
                    activeDot={{ r: 5 }}
                    name={`${ticker1} (rebased)`}
                  />
                  <Line
                    type="monotone"
                    dataKey="B_norm"
                    stroke="#16a34a"
                    dot={false}
                    activeDot={{ r: 5 }}
                    name={`${ticker2} (rebased)`}
                  />
                  <Brush
                    dataKey="timestamp"
                    height={20}
                    stroke="#2563eb"
                    travellerWidth={10}
                    tickFormatter={formatBrushDate}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={styles.emptyState}>Price overlay will appear after data is loaded.</div>
        )}
      </section>

      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>PnL Curve</div>
            <div style={styles.panelSub}>Cumulative strategy performance over time.</div>
          </div>
        </div>

        {enriched.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 1000, height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={enriched}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    dataKey="timestamp"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={formatAxisDate}
                    minTickGap={32}
                    scale="time"
                  />
                  <YAxis domain={["auto", "auto"]} />
                  <Tooltip
                    cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }}
                    formatter={(value, name) => [formatTooltipValue(value), name]}
                    labelFormatter={formatTooltipDate}
                  />
                  <Line
                    type="monotone"
                    dataKey="pnl"
                    stroke="#16a34a"
                    dot={false}
                    activeDot={{ r: 6 }}
                    name="PnL"
                  />
                  <Brush
                    dataKey="timestamp"
                    height={20}
                    stroke="#16a34a"
                    travellerWidth={10}
                    tickFormatter={formatBrushDate}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={styles.emptyState}>PnL will appear here after analysis.</div>
        )}
      </section>
    </div>
  );
}

function StatPill({ label, value }) {
  return (
    <div style={styles.statPill}>
      <span style={styles.statLabel}>{label}</span>
      <span style={styles.statValue}>{value}</span>
    </div>
  );
}

function MetricRow({ label, value }) {
  return (
    <div style={styles.metricRow}>
      <span style={styles.metricLabel}>{label}</span>
      <span style={styles.metricValue}>{value ?? "-"}</span>
    </div>
  );
}

function TradeMarker({ cx, cy, fill, direction }) {
  if (cx == null || cy == null) {
    return null;
  }

  const size = 8;
  const points =
    direction === "up"
      ? `${cx},${cy - size} ${cx - size},${cy + size} ${cx + size},${cy + size}`
      : `${cx},${cy + size} ${cx - size},${cy - size} ${cx + size},${cy - size}`;

  return <polygon points={points} fill={fill} stroke="#ffffff" strokeWidth={1.5} />;
}

function SpreadChartTooltip({ active, payload }) {
  if (!active || !payload?.length) {
    return null;
  }

  const row = payload[0]?.payload;
  if (!row) {
    return null;
  }

  return (
    <div style={styles.tooltipCard}>
      <div style={styles.tooltipTitle}>{row.Date}</div>
      <div style={{ ...styles.tooltipRow, color: "#2563eb" }}>
        Spread: {formatNumber(row.spread)}
      </div>
      <div style={{ ...styles.tooltipRow, color: "#dc2626" }}>
        Z-score: {formatNumber(row.z)}
      </div>
      {row.buyMarker != null && (
        <div style={{ ...styles.tooltipRow, color: "#16a34a" }}>
          BUY entry: {formatNumber(row.buyMarker)}
        </div>
      )}
      {row.sellMarker != null && (
        <div style={{ ...styles.tooltipRow, color: "#dc2626" }}>
          SELL entry: {formatNumber(row.sellMarker)}
        </div>
      )}
      {row.signal === 0 && (
        <div style={{ ...styles.tooltipRow, color: "#64748b" }}>
          No new entry on this bar
        </div>
      )}
    </div>
  );
}

function Backtest({ enriched, stats, pvalue, beta }) {
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Backtest Summary</div>
            <div style={styles.panelSub}>
              Production-style metrics from the backend backtest engine.
            </div>
          </div>
        </div>

        <div style={styles.kpiGrid}>
          <KpiCard title="Cointegration p-value" value={formatNumber(pvalue)} hint="ADF pair test" />
          <KpiCard title="Beta" value={formatNumber(beta)} hint="OLS slope" />
          <KpiCard title="Final PnL" value={formatNumber(stats.finalPnl)} hint="Net strategy result" />
          <KpiCard title="Trades" value={stats.trades || 0} hint="Completed trades" />
          <KpiCard title="Win Rate" value={formatPercent(stats.winRate)} hint="Wins / trades" />
          <KpiCard title="Sharpe" value={formatNumber(stats.sharpe)} hint="Annualized" />
          <KpiCard
            title="Max Drawdown"
            value={formatNumber(stats.maxDrawdown)}
            hint="Peak-to-trough"
          />
          <KpiCard
            title="Profit Factor"
            value={formatRatio(stats.profitFactor)}
            hint="Gross profit / gross loss"
          />
        </div>
      </section>

      <section style={styles.panel}>
        {enriched.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 1000, height: 360 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={enriched}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    dataKey="timestamp"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={formatAxisDate}
                    minTickGap={32}
                    scale="time"
                  />
                  <YAxis domain={["auto", "auto"]} />
                  <Tooltip
                    cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }}
                    formatter={(value, name) => [formatTooltipValue(value), name]}
                    labelFormatter={formatTooltipDate}
                  />
                  <Line
                    type="monotone"
                    dataKey="pnl"
                    stroke="#16a34a"
                    dot={false}
                    activeDot={{ r: 6 }}
                    name="PnL"
                  />
                  <Brush
                    dataKey="timestamp"
                    height={20}
                    stroke="#16a34a"
                    travellerWidth={10}
                    tickFormatter={formatBrushDate}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={styles.emptyState}>No backtest data yet.</div>
        )}
      </section>
    </div>
  );
}

function Logs({ trades, setActive }) {
  const [sortBy, setSortBy] = useState("entry_date");
  const [sortAsc, setSortAsc] = useState(false);

  const sortedTrades = useMemo(() => {
    const rows = [...(trades || [])];
    rows.sort((left, right) => compareTradeRows(left, right, sortBy, sortAsc));
    return rows;
  }, [sortAsc, sortBy, trades]);

  const handleSort = (key) => {
    if (sortBy === key) {
      setSortAsc((previous) => !previous);
    } else {
      setSortBy(key);
      setSortAsc(true);
    }
  };

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Completed Trade Log</div>
            <div style={styles.panelSub}>
              Closed trades only, including holding period and realized PnL.
            </div>
          </div>

          <button onClick={() => setActive("dashboard")} style={styles.backButton}>
            Back to Overview
          </button>
        </div>

        {sortedTrades.length ? (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("entry_date")} style={styles.sortButton}>
                      Entry Date {sortMark(sortBy, sortAsc, "entry_date")}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("exit_date")} style={styles.sortButton}>
                      Exit Date {sortMark(sortBy, sortAsc, "exit_date")}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("side")} style={styles.sortButton}>
                      Side {sortMark(sortBy, sortAsc, "side")}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("trade_pnl")} style={styles.sortButton}>
                      PnL {sortMark(sortBy, sortAsc, "trade_pnl")}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("holding_period")} style={styles.sortButton}>
                      Holding Days {sortMark(sortBy, sortAsc, "holding_period")}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedTrades.map((trade, index) => (
                  <tr key={`${trade.entry_date}-${trade.exit_date}-${index}`}>
                    <td style={styles.td}>{trade.entry_date}</td>
                    <td style={styles.td}>{trade.exit_date}</td>
                    <td style={styles.td}>
                      <TradeSideBadge side={trade.side} />
                    </td>
                    <td
                      style={{
                        ...styles.td,
                        color: Number(trade.trade_pnl) >= 0 ? "#166534" : "#b91c1c",
                        fontWeight: 700,
                      }}
                    >
                      {formatNumber(trade.trade_pnl)}
                    </td>
                    <td style={styles.td}>{trade.holding_period}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={styles.emptyState}>Run analysis to generate completed trades.</div>
        )}
      </section>
    </div>
  );
}

function Callout({ tone, text, compact = false }) {
  const toneStyles = {
    error: {
      background: "#fef2f2",
      border: "1px solid #fecaca",
      color: "#b91c1c",
    },
    info: {
      background: "#eff6ff",
      border: "1px solid #bfdbfe",
      color: "#1d4ed8",
    },
  };

  return (
    <div
      style={{
        ...styles.callout,
        ...(toneStyles[tone] || toneStyles.info),
        marginTop: compact ? 12 : 0,
      }}
    >
      {text}
    </div>
  );
}

function TradeSideBadge({ side }) {
  const isLong = side === "Long Spread";
  return (
    <span
      style={{
        ...styles.badge,
        background: isLong ? "#dcfce7" : "#fee2e2",
        color: isLong ? "#166534" : "#991b1b",
      }}
    >
      {isLong ? "BUY" : "SELL"}
    </span>
  );
}

function ensurePnL(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [];
  }

  const hasBackendPnL = rows.every((row) => Number.isFinite(Number(row.pnl)));
  if (hasBackendPnL) {
    return rows.map((row) => ({
      ...row,
      timestamp: parseDateValue(row.Date),
      pnl: Number(row.pnl),
      spread: toNumberOrNull(row.spread),
      z: toNumberOrNull(row.z),
      signal: Number(row.signal ?? 0),
      position: Number(row.position ?? 0),
    }));
  }

  let position = 0;
  let cumulativePnl = 0;

  return rows.map((row, index) => {
    const signal = Number(row.signal ?? 0);
    if (signal === 1) {
      position = 1;
    } else if (signal === -1) {
      position = -1;
    }

    if (index > 0) {
      const prevSpread = Number(rows[index - 1].spread ?? 0);
      const currSpread = Number(row.spread ?? 0);
      cumulativePnl += position * (currSpread - prevSpread);
    }

    return {
      ...row,
      timestamp: parseDateValue(row.Date),
      pnl: Number(cumulativePnl.toFixed(6)),
      spread: toNumberOrNull(row.spread),
      z: toNumberOrNull(row.z),
      signal,
      position,
    };
  });
}

function addSignalMarkers(rows) {
  return rows.map((row) => {
    const signal = Number(row.signal ?? 0);
    return {
      ...row,
      buyMarker: signal === 1 ? row.spread : null,
      sellMarker: signal === -1 ? row.spread : null,
    };
  });
}

function calcRisk(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { sharpeRaw: null, maxDrawdownRaw: null };
  }

  const pnls = rows.map((row) => Number(row.pnl ?? 0));
  const deltas = [];

  for (let index = 1; index < pnls.length; index += 1) {
    deltas.push(pnls[index] - pnls[index - 1]);
  }

  let sharpe = null;
  if (deltas.length > 1) {
    const mean = deltas.reduce((sum, value) => sum + value, 0) / deltas.length;
    const variance =
      deltas.reduce((sum, value) => sum + (value - mean) ** 2, 0) / deltas.length;
    const std = Math.sqrt(variance);
    sharpe = std === 0 ? 0 : (mean / std) * Math.sqrt(252);
  }

  let peak = pnls[0];
  let maxDrawdown = 0;

  pnls.forEach((pnl) => {
    if (pnl > peak) {
      peak = pnl;
    }
    const drawdown = pnl - peak;
    if (drawdown < maxDrawdown) {
      maxDrawdown = drawdown;
    }
  });

  return {
    sharpeRaw: sharpe,
    maxDrawdownRaw: maxDrawdown,
  };
}

function buildPairHealth(pvalue, stats) {
  const pComponent = pvalue == null ? 0 : clamp((0.1 - pvalue) / 0.1, 0, 1) * 45;
  const sharpeComponent = clamp((Number(stats.sharpe ?? 0) + 1) / 3, 0, 1) * 20;
  const winRateComponent = clamp(Number(stats.winRate ?? 0), 0, 1) * 20;
  const tradeComponent = clamp(Number(stats.trades ?? 0) / 12, 0, 1) * 15;

  const score = Math.round(pComponent + sharpeComponent + winRateComponent + tradeComponent);
  const cointegrated = pvalue != null && Number(pvalue) < 0.05;

  let recommendation = "Weak";
  if (cointegrated && score >= 75) {
    recommendation = "Strong";
  } else if (score >= 50) {
    recommendation = "Borderline";
  }

  const reason = cointegrated
    ? `The pair passes the 5% cointegration screen with a ${recommendation.toLowerCase()} tradability profile.`
    : "The pair does not pass the 5% cointegration screen, so sizing should stay conservative.";

  return { score, cointegrated, recommendation, reason };
}

function addPriceOverlay(rows) {
  if (!rows.length) {
    return [];
  }

  const baseA = Number(rows[0]?.A ?? 0) || 1;
  const baseB = Number(rows[0]?.B ?? 0) || 1;

  return rows.map((row) => ({
    ...row,
    A_norm: (Number(row.A ?? 0) / baseA) * 100,
    B_norm: (Number(row.B ?? 0) / baseB) * 100,
    timestamp: row.timestamp ?? parseDateValue(row.Date),
  }));
}

function sortRowsByDate(rows) {
  return [...rows].sort((left, right) => parseDateValue(left.Date) - parseDateValue(right.Date));
}

function compareTradeRows(left, right, key, asc) {
  let result = 0;

  if (key === "entry_date" || key === "exit_date") {
    result = parseDateValue(left[key]) - parseDateValue(right[key]);
  } else if (key === "side") {
    result = String(left.side ?? "").localeCompare(String(right.side ?? ""));
  } else {
    result = Number(left[key] ?? 0) - Number(right[key] ?? 0);
  }

  return asc ? result : -result;
}

function parseDateValue(value) {
  if (!value) {
    return 0;
  }

  const parsed = Date.parse(value);
  if (!Number.isNaN(parsed)) {
    return parsed;
  }

  const parts = String(value).split(/[/-]/).map((part) => part.trim());
  if (parts.length !== 3) {
    return 0;
  }

  const [first, second, third] = parts;
  if (first.length === 4) {
    const timestamp = Date.parse(`${first}-${second.padStart(2, "0")}-${third.padStart(2, "0")}`);
    return Number.isNaN(timestamp) ? 0 : timestamp;
  }

  const year = third.length === 2 ? `20${third}` : third;
  const timestamp = Date.parse(`${year}-${second.padStart(2, "0")}-${first.padStart(2, "0")}`);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function signalText(signal) {
  if (Number(signal) === 1) {
    return "BUY";
  }
  if (Number(signal) === -1) {
    return "SELL";
  }
  return "HOLD";
}

function toNumberOrNull(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function formatNumber(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) {
    return "-";
  }
  return Number(value).toFixed(4);
}

function formatPercent(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) {
    return "-";
  }
  return `${(Number(value) * 100).toFixed(1)}%`;
}

function formatRatio(value) {
  if (value === undefined || value === null) {
    return "-";
  }
  if (value === Infinity) {
    return "Infinity";
  }
  return formatNumber(value);
}

function formatTooltipValue(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) {
    return "-";
  }
  return Number(value).toFixed(4);
}

function formatAxisDate(value) {
  if (!value) {
    return "";
  }
  return new Date(value).toLocaleDateString("en-CA", {
    month: "short",
    day: "2-digit",
  });
}

function formatBrushDate(value) {
  if (!value) {
    return "";
  }
  return new Date(value).toLocaleDateString("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function formatTooltipDate(value) {
  if (!value) {
    return "";
  }
  return new Date(value).toLocaleDateString("en-CA", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

function sortMark(sortBy, sortAsc, key) {
  if (sortBy !== key) {
    return "";
  }
  return sortAsc ? "▲" : "▼";
}

const styles = {
  shell: {
    minHeight: "100vh",
    height: "100vh",
    display: "flex",
    background: "#0f172a",
    colorScheme: "light",
    overflow: "hidden",
  },
  mainWrap: {
    flex: 1,
    background: "#f1f5f9",
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    overflow: "hidden",
  },
  main: {
    flex: "1 1 auto",
    padding: 28,
    overflowY: "auto",
    overflowX: "hidden",
  },
  topbar: {
    position: "sticky",
    top: 0,
    zIndex: 20,
    background: "rgba(255,255,255,0.86)",
    backdropFilter: "blur(10px)",
    borderBottom: "1px solid #e2e8f0",
    padding: "20px 28px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 20,
    flexWrap: "wrap",
  },
  sidebar: {
    width: "clamp(220px, 22vw, 260px)",
    background: "linear-gradient(180deg, #0f172a 0%, #111827 100%)",
    color: "#fff",
    padding: 20,
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    borderRight: "1px solid rgba(255,255,255,0.06)",
  },
  brandBlock: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    marginBottom: 28,
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    background: "linear-gradient(135deg, #2563eb, #22c55e)",
    display: "grid",
    placeItems: "center",
    fontWeight: 800,
    fontSize: 20,
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: 700,
    lineHeight: 1.1,
  },
  brandSub: {
    color: "#94a3b8",
    fontSize: 13,
    marginTop: 4,
  },
  navLabel: {
    color: "#94a3b8",
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: "0.12em",
    marginBottom: 10,
  },
  navItem: {
    width: "100%",
    textAlign: "left",
    padding: "12px 14px",
    background: "transparent",
    border: "1px solid rgba(255,255,255,0.08)",
    color: "#e5e7eb",
    borderRadius: 12,
    cursor: "pointer",
    fontSize: 14,
  },
  navItemActive: {
    background: "rgba(37, 99, 235, 0.18)",
    border: "1px solid rgba(37, 99, 235, 0.38)",
    color: "#fff",
  },
  sidebarFooter: {
    marginTop: 20,
    paddingTop: 18,
    borderTop: "1px solid rgba(255,255,255,0.08)",
  },
  livePill: {
    display: "inline-flex",
    marginTop: 8,
    alignItems: "center",
    gap: 8,
    background: "#052e16",
    color: "#4ade80",
    padding: "8px 12px",
    borderRadius: 999,
    fontSize: 13,
    fontWeight: 600,
  },
  smallMuted: {
    color: "#94a3b8",
    fontSize: 12,
  },
  pageTitle: {
    margin: 0,
    fontSize: 28,
    color: "#0f172a",
  },
  pageSub: {
    marginTop: 6,
    color: "#475569",
    fontSize: 14,
  },
  topbarRight: {
    display: "flex",
    gap: 12,
    flexWrap: "wrap",
    alignItems: "center",
  },
  backButton: {
    border: "1px solid #cbd5e1",
    background: "#fff",
    color: "#0f172a",
    padding: "10px 14px",
    borderRadius: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  miniStat: {
    minWidth: 120,
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 14,
    padding: "12px 14px",
    boxShadow: "0 1px 4px rgba(15, 23, 42, 0.04)",
  },
  miniStatValue: {
    fontSize: 18,
    fontWeight: 700,
    color: "#0f172a",
    marginTop: 4,
  },
  panel: {
    background: "#fff",
    borderRadius: 20,
    padding: 22,
    border: "1px solid #e2e8f0",
    boxShadow: "0 4px 20px rgba(15, 23, 42, 0.05)",
  },
  panelHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 14,
    marginBottom: 18,
    flexWrap: "wrap",
  },
  panelTitle: {
    fontSize: 18,
    fontWeight: 700,
    color: "#0f172a",
  },
  panelSub: {
    marginTop: 5,
    color: "#64748b",
    fontSize: 13,
  },
  badgeNeutral: {
    background: "#eff6ff",
    color: "#1d4ed8",
    borderRadius: 999,
    padding: "8px 12px",
    fontSize: 12,
    fontWeight: 700,
    whiteSpace: "nowrap",
  },
  kpiGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
    gap: 16,
  },
  kpiCard: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 18,
    padding: 20,
    boxShadow: "0 2px 10px rgba(15,23,42,0.04)",
    minWidth: 0,
  },
  kpiValue: {
    marginTop: 10,
    fontSize: 28,
    fontWeight: 800,
    color: "#0f172a",
  },
  kpiHint: {
    marginTop: 6,
    color: "#64748b",
    fontSize: 13,
  },
  grid2: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
    gap: 20,
  },
  controlRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: 16,
    alignItems: "center",
  },
  controlLabel: {
    display: "grid",
    gap: 12,
    fontSize: 14,
    color: "#0f172a",
    fontWeight: 600,
  },
  slider: {
    width: "100%",
    accentColor: "#2563eb",
  },
  controlValueBox: {
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 16,
  },
  controlValue: {
    fontSize: 24,
    fontWeight: 800,
    marginTop: 6,
  },
  controlHint: {
    marginTop: 8,
    color: "#64748b",
    fontSize: 12,
  },
  workflowList: {
    margin: 0,
    paddingLeft: 20,
    color: "#334155",
    display: "grid",
    gap: 10,
    lineHeight: 1.6,
  },
  signalSummary: {
    display: "flex",
    gap: 12,
    flexWrap: "wrap",
  },
  signalCard: {
    border: "1px solid",
    borderRadius: 16,
    padding: 16,
    minWidth: 170,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  signalPill: {
    color: "#fff",
    fontWeight: 800,
    borderRadius: 999,
    padding: "6px 10px",
    fontSize: 12,
  },
  signalCount: {
    fontSize: 26,
    fontWeight: 800,
    color: "#0f172a",
  },
  noteBox: {
    marginTop: 14,
    background: "#f8fafc",
    border: "1px dashed #cbd5e1",
    color: "#475569",
    borderRadius: 14,
    padding: 14,
    fontSize: 13,
    lineHeight: 1.5,
  },
  tableWrap: {
    overflowX: "auto",
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: 14,
  },
  th: {
    textAlign: "left",
    padding: "12px 14px",
    borderBottom: "1px solid #e2e8f0",
    color: "#334155",
    background: "#f8fafc",
  },
  td: {
    padding: "12px 14px",
    borderBottom: "1px solid #e2e8f0",
    color: "#0f172a",
  },
  emptyState: {
    background: "#f8fafc",
    border: "1px dashed #cbd5e1",
    borderRadius: 16,
    padding: 22,
    color: "#64748b",
    textAlign: "center",
  },
  primaryButton: {
    border: "none",
    background: "linear-gradient(135deg, #2563eb, #1d4ed8)",
    color: "#fff",
    fontWeight: 700,
    borderRadius: 14,
    padding: "12px 18px",
    boxShadow: "0 8px 24px rgba(37,99,235,0.18)",
    cursor: "pointer",
  },
  analysisControls: {
    display: "flex",
    gap: 12,
    alignItems: "center",
    flexWrap: "wrap",
    marginTop: 14,
    marginBottom: 12,
  },
  switchPill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    borderRadius: 999,
    border: "1px solid #e2e8f0",
    background: "#f8fafc",
    color: "#0f172a",
    fontSize: 13,
    fontWeight: 600,
  },
  windowPill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    borderRadius: 999,
    border: "1px solid #e2e8f0",
    background: "#f8fafc",
    color: "#0f172a",
    fontSize: 13,
    fontWeight: 600,
  },
  windowInput: {
    width: 72,
    padding: "8px 10px",
    borderRadius: 10,
    border: "1px solid #cbd5e1",
    background: "#fff",
    textAlign: "center",
    outline: "none",
  },
  analysisStats: {
    display: "flex",
    gap: 12,
    flexWrap: "wrap",
  },
  statPill: {
    display: "inline-flex",
    gap: 10,
    alignItems: "center",
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    borderRadius: 999,
    padding: "10px 14px",
  },
  statLabel: {
    color: "#64748b",
    fontSize: 13,
  },
  statValue: {
    color: "#0f172a",
    fontWeight: 700,
  },
  badge: {
    display: "inline-flex",
    padding: "6px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 700,
  },
  sortButton: {
    all: "unset",
    cursor: "pointer",
    fontWeight: 700,
    color: "#334155",
  },
  textInput: {
    width: "100%",
    padding: "12px 14px",
    borderRadius: 12,
    border: "1px solid #cbd5e1",
    background: "#fff",
    outline: "none",
    boxSizing: "border-box",
  },
  dropZone: {
    border: "2px dashed #cbd5e1",
    borderRadius: 20,
    padding: 40,
    textAlign: "center",
    cursor: "pointer",
    background: "#f8fafc",
    transition: "0.2s",
  },
  formGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    gap: 10,
  },
  callout: {
    borderRadius: 14,
    padding: "12px 14px",
    fontSize: 13,
    lineHeight: 1.5,
  },
  metricList: {
    display: "grid",
    gap: 10,
  },
  metricRow: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    paddingBottom: 10,
    borderBottom: "1px solid #e2e8f0",
  },
  metricLabel: {
    color: "#64748b",
    fontSize: 14,
  },
  metricValue: {
    color: "#0f172a",
    fontWeight: 700,
  },
  healthScore: {
    display: "flex",
    gap: 18,
    alignItems: "center",
    flexWrap: "wrap",
  },
  healthRing: {
    width: 84,
    height: 84,
    borderRadius: "50%",
    display: "grid",
    placeItems: "center",
    background: "linear-gradient(135deg, #dbeafe, #dcfce7)",
    color: "#0f172a",
    fontSize: 24,
    fontWeight: 800,
    border: "1px solid #bfdbfe",
  },
  healthText: {
    marginTop: 4,
    color: "#0f172a",
    fontSize: 18,
    fontWeight: 700,
  },
  tooltipCard: {
    background: "rgba(255,255,255,0.98)",
    border: "1px solid #e2e8f0",
    borderRadius: 14,
    padding: "12px 14px",
    boxShadow: "0 8px 24px rgba(15, 23, 42, 0.12)",
  },
  tooltipTitle: {
    color: "#0f172a",
    fontWeight: 700,
    marginBottom: 8,
  },
  tooltipRow: {
    fontSize: 13,
    lineHeight: 1.6,
  },
};
