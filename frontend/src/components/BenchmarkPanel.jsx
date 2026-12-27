import { useState, useEffect, useRef } from 'react'
import Plotly from 'plotly.js-dist-min'
import styles from './BenchmarkPanel.module.css'
import ProgressBar from './ProgressBar.jsx'

const METHODS = ['spatial', 'global', 'local', 'banksy', 'graph_ae', 'lof_spatial', 'notebook_baseline']
const METHOD_DISPLAY = {
  spatial: 'Spatial ★',
  global: 'Global-IF',
  local: 'Local',
  banksy: 'BANKSY-IF',
  graph_ae: 'Graph-AE',
  lof_spatial: 'LOF-Spatial',
  notebook_baseline: 'Baseline',
}
const SUBSET_COLORS = {
  all: '#7c3aed',
  single: '#06b6d4',
  blob: '#ec4899',
}

export default function BenchmarkPanel() {
  const [demo, setDemo] = useState('synthetic')
  const [seeds, setSeeds] = useState(3)
  const [benchId, setBenchId] = useState(null)
  const [job, setJob] = useState(null)
  const [summary, setSummary] = useState(null)
  const [metric, setMetric] = useState('auroc')
  const [subset, setSubset] = useState('all')
  const auroc_ref = useRef(null)
  const ap_ref = useRef(null)

  async function handleRun() {
    const fd = new FormData()
    fd.append('demo', demo)
    fd.append('seeds', seeds)
    setJob({ status: 'running', progress: 0.05, message: 'Starting benchmark…' })
    setSummary(null)

    try {
      const res = await fetch('/api/benchmark', { method: 'POST', body: fd })
      if (!res.ok) throw new Error((await res.json()).detail)
      const { bench_id } = await res.json()
      setBenchId(bench_id)

      // Stream via SSE
      const evtSrc = new EventSource(`/api/benchmark/${bench_id}/stream`)
      evtSrc.onmessage = (e) => {
        const data = JSON.parse(e.data)
        setJob({ status: data.status, progress: data.progress || 0, message: data.message || '' })
        if (data.status === 'done') {
          evtSrc.close()
          setSummary(data.summary)
        } else if (data.status === 'error') {
          evtSrc.close()
          setJob(j => ({ ...j, message: data.error || 'Error' }))
        }
      }
      evtSrc.onerror = () => { evtSrc.close(); pollBench(bench_id) }
    } catch (err) {
      setJob({ status: 'error', progress: 0, message: err.message })
    }
  }

  async function pollBench(bid) {
    for (;;) {
      await new Promise(r => setTimeout(r, 1200))
      const data = await fetch(`/api/benchmark/${bid}`).then(r => r.json()).catch(() => null)
      if (!data) continue
      setJob({ status: data.status, progress: data.progress || 0, message: data.message || '' })
      if (data.status === 'done') { setSummary(data.summary); return }
      if (data.status === 'error') return
    }
  }

  // Render charts when summary arrives
  useEffect(() => {
    if (!summary || !auroc_ref.current || !ap_ref.current) return
    renderChart(auroc_ref.current, summary, 'auroc_mean', 'AUROC')
    renderChart(ap_ref.current, summary, 'ap_mean', 'Average Precision')
  }, [summary])

  function renderChart(el, data, key, title) {
    const subsets = ['all', 'single', 'blob']
    const methods = METHODS.filter(m => data.some(r => r.method === m))

    const traces = subsets.map(sub => ({
      type: 'bar',
      name: sub.charAt(0).toUpperCase() + sub.slice(1),
      x: methods.map(m => METHOD_DISPLAY[m] || m),
      y: methods.map(m => {
        const row = data.find(r => r.method === m && r.subset === sub)
        return row ? row[key] : null
      }),
      error_y: {
        type: 'data',
        array: methods.map(m => {
          const row = data.find(r => r.method === m && r.subset === sub)
          return row ? row[key.replace('mean', 'std')] : null
        }),
        visible: true,
        color: 'rgba(255,255,255,0.3)',
        thickness: 1.5,
        width: 4,
      },
      marker: {
        color: SUBSET_COLORS[sub],
        opacity: 0.85,
        line: { color: 'rgba(255,255,255,0.1)', width: 1 },
      },
    }))

    Plotly.react(el, traces, {
      title: { text: title, font: { color: '#e2e8f0', family: 'Inter', size: 14 }, x: 0.02 },
      barmode: 'group',
      bargap: 0.2,
      bargroupgap: 0.08,
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      font: { family: 'Inter', color: '#94a3b8', size: 11 },
      xaxis: { gridcolor: 'rgba(255,255,255,0.05)', zeroline: false, tickfont: { size: 11 } },
      yaxis: { gridcolor: 'rgba(255,255,255,0.05)', zeroline: false, range: [0, 1.05], title: { text: title, font: { size: 11 } } },
      legend: { bgcolor: 'rgba(0,0,0,0)', bordercolor: 'rgba(255,255,255,0.08)', font: { size: 11 } },
      margin: { l: 50, r: 20, t: 40, b: 60 },
      hoverlabel: { bgcolor: '#1e2433', font: { family: 'Inter', size: 11 } },
    }, { responsive: true, displaylogo: false })
  }

  return (
    <div>
      {/* Page title */}
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>
            <span>📊</span>
            Method <span className="text-gradient">Benchmark</span>
          </h1>
          <p className={styles.pageSub}>
            Compare all 6 anomaly detection methods on synthetic anomaly injection — AUROC, AP, F1 across seeds.
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className={`${styles.controls} glass-card`}>
        <div className={styles.controlRow}>
          <div className={styles.controlItem}>
            <label className="form-label">Dataset</label>
            <select id="bench-demo" className="form-select" value={demo} onChange={e => setDemo(e.target.value)} style={{ width: 260 }}>
              <option value="synthetic">Synthetic Grid (fast, recommended)</option>
              <option value="visium_mouse_brain">Visium Mouse Brain (downloads ~30 MB)</option>
            </select>
          </div>
          <div className={styles.controlItem}>
            <label className="form-label">Seeds (repetitions)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                id="bench-seeds"
                type="range"
                className="form-range"
                min={1} max={10} step={1}
                value={seeds}
                onChange={e => setSeeds(parseInt(e.target.value))}
                style={{ width: 120 }}
              />
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 14, color: 'var(--purple-light)', minWidth: 20 }}>{seeds}</span>
            </div>
          </div>
          <button
            id="bench-run-btn"
            className="btn btn-primary"
            onClick={handleRun}
            disabled={job?.status === 'running'}
            style={{ marginTop: 20 }}
          >
            {job?.status === 'running' ? '⏳ Running…' : '▶ Run Benchmark'}
          </button>
        </div>
        {job && (
          <div style={{ marginTop: 12 }}>
            <ProgressBar status={job.status} progress={job.progress} message={job.message} />
          </div>
        )}
      </div>

      {/* Results */}
      {summary ? (
        <div className={`${styles.results} fade-in`}>
          {/* Charts */}
          <div className={styles.chartsGrid}>
            <div className={`glass-card ${styles.chartCard}`}>
              <div ref={auroc_ref} style={{ height: 340 }} id="bench-auroc-chart" />
            </div>
            <div className={`glass-card ${styles.chartCard}`}>
              <div ref={ap_ref} style={{ height: 340 }} id="bench-ap-chart" />
            </div>
          </div>

          {/* Summary table */}
          <div className={`glass-card ${styles.tableCard}`}>
            <div className={styles.tableHeader}>
              <h2 className={styles.tableTitle}>📋 Full Results Table</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                {['all', 'single', 'blob'].map(s => (
                  <button
                    key={s}
                    id={`bench-subset-${s}`}
                    className={`btn btn-secondary btn-sm ${subset === s ? styles.activeFilter : ''}`}
                    onClick={() => setSubset(s)}
                    style={subset === s ? { borderColor: SUBSET_COLORS[s], color: SUBSET_COLORS[s] } : {}}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <table className="data-table" style={{ marginTop: 12 }}>
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Category</th>
                  <th>AUROC ↑</th>
                  <th>AP ↑</th>
                  <th>F1 ↑</th>
                </tr>
              </thead>
              <tbody>
                {METHODS.map(m => {
                  const row = summary.find(r => r.method === m && r.subset === subset)
                  if (!row) return null
                  const isBest = summary
                    .filter(r => r.subset === subset && r.method !== 'notebook_baseline')
                    .every(r => (r.auroc_mean || 0) <= (row.auroc_mean || 0))
                  return (
                    <tr key={m} className={isBest && m !== 'notebook_baseline' ? styles.bestRow : ''}>
                      <td>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{METHOD_DISPLAY[m] || m}</span>
                        {isBest && m !== 'notebook_baseline' && (
                          <span className="badge badge-green" style={{ marginLeft: 6, fontSize: 9 }}>best</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${m.includes('banksy') || m.includes('graph') ? 'badge-purple' : m === 'spatial' ? 'badge-cyan' : 'badge-cyan'}`}>
                          {m === 'spatial' ? 'composite' : m.includes('banksy') || m.includes('graph') ? 'graph' : 'classical'}
                        </span>
                      </td>
                      <MetricCell val={row.auroc_mean} std={row.auroc_std} />
                      <MetricCell val={row.ap_mean} std={row.ap_std} />
                      <MetricCell val={row.f1_mean} std={row.f1_std} />
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)' }}>
              Mean ± std over {seeds} seed(s). Subset: <strong>{subset}</strong> anomaly type vs normal.
            </p>
          </div>

          {/* Method legend */}
          <div className={`glass-card ${styles.legendCard}`}>
            <h2 className={styles.tableTitle} style={{ marginBottom: 14 }}>🔬 Method Guide</h2>
            <div className={styles.legendGrid}>
              {METHODS.filter(m => m !== 'notebook_baseline').map(m => (
                <MethodCard key={m} name={m} display={METHOD_DISPLAY[m]} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        !job && (
          <div className="empty-state" style={{ minHeight: 400 }}>
            <div className="empty-state-icon">🚀</div>
            <h3 style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>Ready to benchmark</h3>
            <p style={{ color: 'var(--text-muted)', maxWidth: 380, lineHeight: 1.6 }}>
              Click <strong>Run Benchmark</strong> to inject synthetic anomalies and compare all 6 detection methods.
              Results include AUROC, Average Precision, and F1.
            </p>
          </div>
        )
      )}
    </div>
  )
}

function MetricCell({ val, std }) {
  if (val == null) return <td style={{ color: 'var(--text-muted)' }}>—</td>
  const color = val >= 0.85 ? 'var(--success)' : val >= 0.75 ? 'var(--cyan)' : val >= 0.65 ? 'var(--warning)' : 'var(--error)'
  return (
    <td>
      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 600, color }}>
        {val.toFixed(3)}
      </span>
      {std != null && (
        <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 2 }}>±{std.toFixed(3)}</span>
      )}
    </td>
  )
}

const METHOD_META = {
  spatial:    { cat: 'composite', desc: 'Geometric mean of global & local rank percentiles. Best general-purpose.' },
  global:     { cat: 'classical', desc: 'Isolation Forest on PCA. Detects globally rare cells.' },
  local:      { cat: 'classical', desc: 'Distance from spatial neighbourhood mean. Catches boundary artefacts.' },
  banksy:     { cat: 'graph',     desc: 'Neighbourhood-augmented Isolation Forest. BANKSY-inspired (2024).' },
  graph_ae:   { cat: 'graph',     desc: 'Graph Autoencoder reconstruction error. Best for compact blobs.' },
  lof_spatial:{ cat: 'classical', desc: 'LOF on PCA + spatial coordinates. Density-based outliers.' },
}

function MethodCard({ name, display }) {
  const { cat, desc } = METHOD_META[name] || {}
  const catColor = cat === 'graph' ? 'badge-purple' : cat === 'composite' ? 'badge-cyan' : 'badge-cyan'
  return (
    <div className={styles.methodLegend}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 500, color: 'var(--text-primary)' }}>{display}</span>
        <span className={`badge ${catColor}`}>{cat}</span>
      </div>
      <p style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>{desc}</p>
    </div>
  )
}
