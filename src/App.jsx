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
} from "recharts";

export default function App() {
  const [active, setActive] = useState("dashboard");
  const [data, setData] = useState([]);
  const [result, setResult] = useState([]);
  const [loading, setLoading] = useState(false);
  const [threshold, setThreshold] = useState(1.0);

  const [source, setSource] = useState("csv");
  const [ticker1, setTicker1] = useState("RELIANCE.NS");
  const [ticker2, setTicker2] = useState("ONGC.NS");
  const [period, setPeriod] = useState("1y");
  const [interval, setIntervalValue] = useState("1d");

  const [rollingZEnabled, setRollingZEnabled] = useState(false);
  const [rollingWindow, setRollingWindow] = useState(20);

  const sortedResult = useMemo(() => sortRowsByDate(result), [result]);
  const enriched = useMemo(() => addPnL(sortedResult), [sortedResult]);
  const risk = useMemo(() => calcRisk(enriched), [enriched]);

  const stats = useMemo(() => {
    if (!enriched.length) {
      return {
        finalPnl: "-",
        trades: 0,
        buySignals: 0,
        sellSignals: 0,
        sharpe: "-",
        maxDrawdown: "-",
      };
    }

    const buySignals = enriched.filter((r) => Number(r.signal) === 1).length;
    const sellSignals = enriched.filter((r) => Number(r.signal) === -1).length;
    const finalPnl = enriched.at(-1)?.pnl ?? 0;

    return {
      finalPnl: formatNumber(finalPnl),
      trades: buySignals + sellSignals,
      buySignals,
      sellSignals,
      sharpe: risk.sharpe,
      maxDrawdown: risk.maxDrawdown,
    };
  }, [enriched, risk]);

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
            />
          )}

          {active === "upload" && (
            <Upload
              data={data}
              setData={setData}
              setResult={setResult}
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
              result={result}
              enriched={enriched}
              setResult={setResult}
              loading={loading}
              setLoading={setLoading}
              threshold={threshold}
              rollingZEnabled={rollingZEnabled}
              setRollingZEnabled={setRollingZEnabled}
              rollingWindow={rollingWindow}
              setRollingWindow={setRollingWindow}
              ticker1={ticker1}
              ticker2={ticker2}
            />
          )}

          {active === "backtest" && <Backtest enriched={enriched} stats={stats} />}
          {active === "logs" && <Logs enriched={enriched} setActive={setActive} />}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Sidebar ---------------- */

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

/* ---------------- Topbar ---------------- */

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

/* ---------------- Dashboard ---------------- */

function Dashboard({ data, stats, threshold, setThreshold }) {
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={styles.kpiGrid}>
        <KpiCard title="Uploaded Rows" value={data.length || 0} hint="CSV preview loaded" />
        <KpiCard title="Signals" value={stats.trades} hint="BUY + SELL events" />
        <KpiCard title="Final PnL" value={stats.finalPnl} hint="Cumulative backtest" />
        <KpiCard title="Sharpe" value={stats.sharpe} hint="Risk-adjusted return" />
        <KpiCard title="Max Drawdown" value={stats.maxDrawdown} hint="Worst peak-to-trough" />
        <KpiCard title="Active Threshold" value={threshold.toFixed(1)} hint="Z-score trigger" />
      </section>

      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Strategy Controls</div>
            <div style={styles.panelSub}>
              Adjust the signal threshold before running analysis.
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
              onChange={(e) => setThreshold(Number(e.target.value))}
              style={styles.slider}
            />
          </label>

          <div style={styles.controlValueBox}>
            <div style={styles.smallMuted}>Current threshold</div>
            <div style={styles.controlValue}>{threshold.toFixed(1)}</div>
          </div>
        </div>
      </section>

      <section style={styles.grid2}>
        <div style={styles.panel}>
          <div style={styles.panelHeader}>
            <div>
              <div style={styles.panelTitle}>Workflow</div>
              <div style={styles.panelSub}>
                Upload CSV → analyze pair → review signals → inspect backtest.
              </div>
            </div>
          </div>

          <ol style={styles.workflowList}>
            <li>Upload a CSV with columns Date, A, B</li>
            <li>Or load market data from Yahoo Finance</li>
            <li>Run analysis to compute spread and z-score</li>
            <li>Review BUY/SELL points on the chart</li>
            <li>Check PnL and trade logs</li>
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
            Use the Analysis tab after uploading data to generate the live strategy output.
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
      <div style={styles.kpiValue}>{value}</div>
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

/* ---------------- Upload ---------------- */

function Upload({
  data,
  setData,
  setResult,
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

  const handleCsvFile = (file) => {
    if (!file) return;

    setError("");
    setLoading(true);
    setFileName(file.name);

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        try {
          const clean = (result.data || [])
            .filter(
              (row) =>
                row &&
                row.Date &&
                row.A !== undefined &&
                row.B !== undefined
            )
            .map((row) => ({
              Date: row.Date,
              A: Number(row.A),
              B: Number(row.B),
            }))
            .filter((row) => Number.isFinite(row.A) && Number.isFinite(row.B));

          setData(clean);
          setResult([]);
          setLoading(false);
        } catch {
          setError("Could not parse CSV.");
          setLoading(false);
        }
      },
      error: () => {
        setError("Could not read CSV file.");
        setLoading(false);
      },
    });
  };

  const handleCsvDrop = (e) => {
    e.preventDefault();
    handleCsvFile(e.dataTransfer.files[0]);
  };

  const loadFromYahoo = async () => {
    setError("");
    setLoading(true);

    try {
      const res = await fetch(
        `http://127.0.0.1:8000/fetch-data?ticker1=${encodeURIComponent(ticker1)}&ticker2=${encodeURIComponent(ticker2)}&period=${encodeURIComponent(period)}&interval=${encodeURIComponent(interval)}`
      );

      const json = await res.json();

      console.log("FETCH:", json);

      if (!json.success) {
        setError(json.error);
        setLoading(false);
        return;
      }

      setData(json.data);
      setResult([]);
      setFileName(`${ticker1} vs ${ticker2}`);
      setLoading(false);
    } catch (err) {
      console.error(err);
      setError("Yahoo Finance fetch failed.");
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

        <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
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
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleCsvDrop}
            onClick={() => document.getElementById("fileInput").click()}
            style={{
              border: "2px dashed #cbd5e1",
              borderRadius: 20,
              padding: 40,
              textAlign: "center",
              cursor: "pointer",
              background: "#f8fafc",
              transition: "0.2s",
            }}
          >
            <p style={{ fontSize: 18, fontWeight: 600 }}>
              📂 Click or Drag CSV here
            </p>

            <p style={{ color: "#64748b", marginTop: 8 }}>
              Supported: Date, A, B columns
            </p>

            {loading && <p style={{ marginTop: 12 }}>⏳ Parsing...</p>}

            {fileName && !loading && (
              <p style={{ marginTop: 12, fontWeight: 600 }}>✅ {fileName}</p>
            )}

            {error && <p style={{ color: "red", marginTop: 12 }}>❌ {error}</p>}

            <input
              id="fileInput"
              type="file"
              accept=".csv"
              onChange={(e) => handleCsvFile(e.target.files[0])}
              style={{ display: "none" }}
            />
          </div>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            <input
              value={ticker1}
              onChange={(e) => setTicker1(e.target.value)}
              placeholder="Ticker 1 (e.g. RELIANCE.NS)"
              style={styles.textInput}
            />
            <input
              value={ticker2}
              onChange={(e) => setTicker2(e.target.value)}
              placeholder="Ticker 2 (e.g. ONGC.NS)"
              style={styles.textInput}
            />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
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
                onChange={(e) => setIntervalValue(e.target.value)}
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

            {error && <div style={{ color: "red" }}>❌ {error}</div>}
          </div>
        )}
      </section>

      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Preview</div>
            <div style={styles.panelSub}>First few cleaned rows from the uploaded file.</div>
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
                {data.slice(0, 6).map((row, idx) => (
                  <tr key={idx}>
                    <td style={styles.td}>{row.Date}</td>
                    <td style={styles.td}>{row.A}</td>
                    <td style={styles.td}>{row.B}</td>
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

/* ---------------- Analysis ---------------- */

function Analysis({
  data,
  result,
  enriched,
  setResult,
  loading,
  setLoading,
  threshold,
  rollingZEnabled,
  setRollingZEnabled,
  rollingWindow,
  setRollingWindow,
  ticker1,
  ticker2,
}) {
  const displayRows = useMemo(() => {
    return rollingZEnabled ? addRollingZ(enriched, rollingWindow) : enriched;
  }, [enriched, rollingZEnabled, rollingWindow]);

  const overlayRows = useMemo(() => addPriceOverlay(enriched), [enriched]);
  const zKey = rollingZEnabled ? "zRolling" : "z";
  const latest = enriched.at(-1);

  const runAnalysis = async () => {
    if (!data.length) {
      alert("Upload CSV first.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("http://127.0.0.1:8000/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const json = await res.json();

      if (!json.success) {
        alert(json.error);
        return;
      }

      setResult(json.data);
    } catch (err) {
      console.error(err);
      alert("Backend not reachable.");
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
              Current threshold: {threshold.toFixed(1)}. Run the strategy to generate spread, z-score, and signals.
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
              onChange={(e) => setRollingZEnabled(e.target.checked)}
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
              onChange={(e) =>
                setRollingWindow(Math.max(5, Number(e.target.value) || 20))
              }
              style={styles.windowInput}
            />
          </label>

          <div style={styles.badgeNeutral}>Price overlay below</div>
        </div>

        <div style={styles.analysisStats}>
          <StatPill label="Rows" value={enriched.length || 0} />
          <StatPill label="Last Signal" value={signalText(latest?.signal)} />
          <StatPill label="Final PnL" value={formatNumber(latest?.pnl)} />
        </div>
      </section>

      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Spread and Z-score</div>
            <div style={styles.panelSub}>
              Blue = spread, Red = z-score, markers = BUY / SELL signals.
            </div>
          </div>
        </div>

        {displayRows.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 1000, height: 420 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={displayRows}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="Date" />
                  <YAxis domain={["auto", "auto"]} />
                  <Tooltip cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }} />
                  <Line
                    type="monotone"
                    dataKey="spread"
                    stroke="#2563eb"
                    dot={false}
                    activeDot={{ r: 6 }}
                    name="Spread"
                  />
                  <Line
                    type="monotone"
                    dataKey={zKey}
                    stroke="#dc2626"
                    dot={false}
                    activeDot={{ r: 6 }}
                    name={rollingZEnabled ? `Rolling Z (${rollingWindow})` : "Z-score"}
                  />
                  <Scatter
                    data={displayRows.filter((d) => Number(d.signal) === 1)}
                    dataKey="spread"
                    fill="#16a34a"
                  />
                  <Scatter
                    data={displayRows.filter((d) => Number(d.signal) === -1)}
                    dataKey="spread"
                    fill="#dc2626"
                  />
                  <Brush dataKey="Date" height={20} stroke="#2563eb" travellerWidth={10} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div style={styles.emptyState}>Run analysis to see the chart.</div>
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
          <div style={styles.badgeNeutral}>Bloomberg-style overlay</div>
        </div>

        {overlayRows.length ? (
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 1000, height: 320 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={overlayRows}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="Date" />
                  <YAxis domain={["auto", "auto"]} />
                  <Tooltip cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }} />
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
                  <Brush dataKey="Date" height={20} stroke="#2563eb" travellerWidth={10} />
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
                  <XAxis dataKey="Date" />
                  <YAxis domain={["auto", "auto"]} />
                  <Tooltip cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }} />
                  <Line
                    type="monotone"
                    dataKey="pnl"
                    stroke="#16a34a"
                    dot={false}
                    activeDot={{ r: 6 }}
                    name="PnL"
                  />
                  <Brush dataKey="Date" height={20} stroke="#16a34a" travellerWidth={10} />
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

/* ---------------- Backtest ---------------- */

function Backtest({ enriched, stats }) {
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <section style={styles.panel}>
        <div style={styles.panelHeader}>
          <div>
            <div style={styles.panelTitle}>Backtest Summary</div>
            <div style={styles.panelSub}>
              Use this page to review strategy performance after analysis.
            </div>
          </div>
        </div>

        <div style={styles.kpiGrid}>
          <KpiCard
            title="Trade Count"
            value={countTrades(enriched)}
            hint="BUY + SELL events"
          />
          <KpiCard
            title="Ending PnL"
            value={formatNumber(enriched.at(-1)?.pnl)}
            hint="Cumulative result"
          />
          <KpiCard title="Sharpe" value={stats.sharpe} hint="Risk-adjusted return" />
          <KpiCard
            title="Max Drawdown"
            value={stats.maxDrawdown}
            hint="Worst peak-to-trough"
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
                  <XAxis dataKey="Date" />
                  <YAxis domain={["auto", "auto"]} />
                  <Tooltip cursor={{ stroke: "#94a3b8", strokeDasharray: "4 4" }} />
                  <Line
                    type="monotone"
                    dataKey="pnl"
                    stroke="#16a34a"
                    dot={false}
                    activeDot={{ r: 6 }}
                  />
                  <Brush dataKey="Date" height={20} stroke="#16a34a" travellerWidth={10} />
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

/* ---------------- Logs ---------------- */

function Logs({ enriched, setActive }) {
  const [sortBy, setSortBy] = useState("Date");
  const [sortAsc, setSortAsc] = useState(false);

  const sortedRows = useMemo(() => {
    const rows = [...enriched];
    rows.sort((a, b) => compareRows(a, b, sortBy, sortAsc));
    return rows;
  }, [enriched, sortBy, sortAsc]);

  const handleSort = (key) => {
    if (sortBy === key) {
      setSortAsc((prev) => !prev);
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
            <div style={styles.panelTitle}>Trade Logs</div>
            <div style={styles.panelSub}>
              Detailed rows from the strategy output.
            </div>
          </div>

          <button onClick={() => setActive("dashboard")} style={styles.backButton}>
            Back to Overview
          </button>
        </div>

        {sortedRows.length ? (
          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("Date")} style={styles.sortButton}>
                      Date {sortBy === "Date" ? (sortAsc ? "▲" : "▼") : ""}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("spread")} style={styles.sortButton}>
                      Spread {sortBy === "spread" ? (sortAsc ? "▲" : "▼") : ""}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("z")} style={styles.sortButton}>
                      Z {sortBy === "z" ? (sortAsc ? "▲" : "▼") : ""}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("signal")} style={styles.sortButton}>
                      Signal {sortBy === "signal" ? (sortAsc ? "▲" : "▼") : ""}
                    </button>
                  </th>
                  <th style={styles.th}>
                    <button onClick={() => handleSort("pnl")} style={styles.sortButton}>
                      PnL {sortBy === "pnl" ? (sortAsc ? "▲" : "▼") : ""}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((row, idx) => (
                  <tr key={idx}>
                    <td style={styles.td}>{row.Date}</td>
                    <td style={styles.td}>{formatNumber(row.spread)}</td>
                    <td style={styles.td}>{formatNumber(row.z)}</td>
                    <td style={styles.td}>
                      <Badge signal={row.signal} />
                    </td>
                    <td style={styles.td}>{formatNumber(row.pnl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={styles.emptyState}>Run analysis to generate trade logs.</div>
        )}
      </section>
    </div>
  );
}

function Badge({ signal }) {
  if (Number(signal) === 1) {
    return (
      <span style={{ ...styles.badge, background: "#dcfce7", color: "#166534" }}>
        BUY
      </span>
    );
  }
  if (Number(signal) === -1) {
    return (
      <span style={{ ...styles.badge, background: "#fee2e2", color: "#991b1b" }}>
        SELL
      </span>
    );
  }
  return (
    <span style={{ ...styles.badge, background: "#e5e7eb", color: "#374151" }}>
      HOLD
    </span>
  );
}

/* ---------------- Helpers ---------------- */

function addPnL(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  let position = 0;
  let cumPnL = 0;

  return rows.map((row, idx) => {
    const signal = Number(row.signal ?? 0);

    if (signal === 1) position = 1;
    if (signal === -1) position = -1;

    if (idx > 0) {
      const prevSpread = Number(rows[idx - 1].spread ?? 0);
      const currSpread = Number(row.spread ?? 0);
      cumPnL += position * (currSpread - prevSpread);
    }

    return {
      ...row,
      pnl: Number(cumPnL.toFixed(4)),
    };
  });
}

function calcRisk(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { sharpe: "-", maxDrawdown: "-" };
  }

  const pnls = rows.map((r) => Number(r.pnl ?? 0));
  const diffs = [];

  for (let i = 1; i < pnls.length; i++) {
    diffs.push(pnls[i] - pnls[i - 1]);
  }

  let sharpe = 0;
  if (diffs.length > 1) {
    const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const variance =
      diffs.reduce((acc, x) => acc + (x - mean) ** 2, 0) / diffs.length;
    const std = Math.sqrt(variance);
    sharpe = std === 0 ? 0 : (mean / std) * Math.sqrt(252);
  }

  let peak = pnls[0];
  let maxDrawdown = 0;

  for (const pnl of pnls) {
    if (pnl > peak) peak = pnl;
    const dd = pnl - peak;
    if (dd < maxDrawdown) maxDrawdown = dd;
  }

  return {
    sharpe: Number.isFinite(sharpe) ? sharpe.toFixed(2) : "-",
    maxDrawdown: formatNumber(maxDrawdown),
  };
}

function countTrades(rows) {
  return rows.filter((r) => Number(r.signal) !== 0).length;
}

function formatNumber(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) return "-";
  return Number(value).toFixed(4);
}

function signalText(signal) {
  if (Number(signal) === 1) return "BUY";
  if (Number(signal) === -1) return "SELL";
  return "HOLD";
}

function parseDateValue(value) {
  if (!value) return 0;

  const direct = Date.parse(value);
  if (!Number.isNaN(direct)) return direct;

  const parts = String(value).split(/[\/-]/).map((part) => part.trim());
  if (parts.length !== 3) return 0;

  const [p1, p2, p3] = parts;

  if (p1.length === 4) {
    const ts = Date.parse(
      `${p1}-${p2.padStart(2, "0")}-${p3.padStart(2, "0")}`
    );
    return Number.isNaN(ts) ? 0 : ts;
  }

  const year = p3.length === 2 ? `20${p3}` : p3;
  const ts = Date.parse(
    `${year}-${p2.padStart(2, "0")}-${p1.padStart(2, "0")}`
  );
  return Number.isNaN(ts) ? 0 : ts;
}

function sortRowsByDate(rows) {
  return [...rows].sort((a, b) => parseDateValue(a.Date) - parseDateValue(b.Date));
}

function addRollingZ(rows, windowSize) {
  const window = Math.max(5, Number(windowSize) || 20);

  return rows.map((row, index) => {
    if (index < window - 1) {
      return { ...row, zRolling: null };
    }

    const slice = rows.slice(index - window + 1, index + 1);
    const spreads = slice.map((r) => Number(r.spread ?? 0));

    const mean = spreads.reduce((sum, x) => sum + x, 0) / spreads.length;
    const variance =
      spreads.reduce((sum, x) => sum + (x - mean) ** 2, 0) / spreads.length;
    const std = Math.sqrt(variance) || 1;

    return {
      ...row,
      zRolling: (Number(row.spread ?? 0) - mean) / std,
    };
  });
}

function addPriceOverlay(rows) {
  if (!rows.length) return [];

  const baseA = Number(rows[0]?.A ?? 0) || 1;
  const baseB = Number(rows[0]?.B ?? 0) || 1;

  return rows.map((row) => ({
    ...row,
    A_norm: (Number(row.A ?? 0) / baseA) * 100,
    B_norm: (Number(row.B ?? 0) / baseB) * 100,
  }));
}

function compareRows(a, b, key, asc) {
  let result = 0;

  if (key === "Date") {
    result = String(a.Date ?? "").localeCompare(String(b.Date ?? ""));
  } else {
    result = Number(a[key] ?? 0) - Number(b[key] ?? 0);
  }

  return asc ? result : -result;
}

/* ---------------- Styles ---------------- */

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
  },
  sidebar: {
    width: 260,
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
    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
    gap: 16,
  },
  kpiCard: {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 18,
    padding: 20,
    boxShadow: "0 2px 10px rgba(15,23,42,0.04)",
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
    gridTemplateColumns: "1.2fr 1fr",
    gap: 20,
  },
  controlRow: {
    display: "grid",
    gridTemplateColumns: "1.2fr 220px",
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
  },
  uploadBox: {
    background: "#f8fafc",
    border: "1px dashed #cbd5e1",
    borderRadius: 18,
    padding: 18,
  },
  fileInput: {
    width: "100%",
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
  },
};