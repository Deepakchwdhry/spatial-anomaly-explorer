import { useState, useRef } from 'react'
import styles from './Sidebar.module.css'

const DEMO_OPTIONS = [
  { value: 'synthetic', label: 'Synthetic Grid (instant)' },
  { value: 'visium_mouse_brain', label: 'Visium Mouse Brain (~30 MB dl)' },
]

const METHOD_DESCRIPTIONS = {
  spatial: 'Recommended · Global × Local composite',
  global: 'Isolation Forest on PCA (globally rare)',
  local: 'Distance from spatial neighbours',
  banksy: 'BANKSY-augmented IF (Singhal 2024)',
  graph_ae: 'Graph Autoencoder reconstruction error',
  lof_spatial: 'LOF + spatial coordinates',
}

export default function Sidebar({ context, onContext, onJobStart, onJobProgress, onJobDone, onJobError }) {
  const [demo, setDemo] = useState('synthetic')
  const [method, setMethod] = useState('spatial')
  const [topPct, setTopPct] = useState(5)
  const [k, setK] = useState(6)
  const [nPcs, setNPcs] = useState(30)
  const [running, setRunning] = useState(false)
  const fileRef = useRef(null)

  async function handleRun() {
    setRunning(true)
    onJobStart()

    const fd = new FormData()
    fd.append('demo', demo)
    fd.append('method', method)
    fd.append('top_pct', topPct)
    fd.append('k', k)
    fd.append('n_pcs', nPcs)
    const f = fileRef.current?.files[0]
    if (f) fd.append('file', f)

    try {
      // Submit job
      const res = await fetch('/api/jobs', { method: 'POST', body: fd })
      if (!res.ok) {
        let errMsg = `Server error (${res.status})`
        try {
          const err = await res.json()
          errMsg = err.detail || errMsg
        } catch {
          // response body is not JSON (e.g. proxy/gateway error)
          const txt = await res.text().catch(() => '')
          if (txt) errMsg = txt.slice(0, 200)
        }
        throw new Error(errMsg)
      }
      const { job_id } = await res.json()

      // Stream progress via SSE
      const evtSrc = new EventSource(`/api/jobs/${job_id}/stream`)
      evtSrc.onmessage = (e) => {
        const job = JSON.parse(e.data)
        if (job.status === 'done') {
          evtSrc.close()
          onJobDone(job.result)
          setRunning(false)
        } else if (job.status === 'error') {
          evtSrc.close()
          onJobError(job.error || 'Unknown error')
          setRunning(false)
        } else {
          onJobProgress({ status: 'running', progress: job.progress || 0.3, message: job.message || 'Processing…' })
        }
      }
      evtSrc.onerror = () => {
        evtSrc.close()
        // Fall back to polling
        pollJob(job_id)
      }
    } catch (err) {
      onJobError(err.message)
      setRunning(false)
    }
  }

  async function pollJob(job_id) {
    for (;;) {
      await new Promise(r => setTimeout(r, 1200))
      try {
        const j = await (await fetch(`/api/jobs/${job_id}`)).json()
        if (j.status === 'done') { onJobDone(j.result); setRunning(false); return }
        if (j.status === 'error') { onJobError(j.error); setRunning(false); return }
        onJobProgress({ status: 'running', progress: j.progress || 0.3, message: j.message || 'Processing…' })
      } catch { /* ignore network blips */ }
    }
  }

  return (
    <div className={`${styles.sidebar} glass-card`}>
      <h2 className={styles.title}>
        <span>⚙</span> Configuration
      </h2>

      {/* Dataset */}
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Dataset</h3>
        <label className="form-label">Demo Data</label>
        <select id="sidebar-demo" className="form-select" value={demo} onChange={e => setDemo(e.target.value)}>
          {DEMO_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>

        <label className="form-label" style={{ marginTop: 12 }}>Upload .h5ad</label>
        <label className={styles.fileLabel} htmlFor="file-upload">
          <span>📂</span>
          <span id="file-name" className={styles.fileName}>
            {fileRef.current?.files[0]?.name || 'Choose file…'}
          </span>
        </label>
        <input
          id="file-upload"
          type="file"
          accept=".h5ad"
          ref={fileRef}
          style={{ display: 'none' }}
          onChange={() => {
            // force re-render to show filename
            document.getElementById('file-name').textContent =
              fileRef.current?.files[0]?.name || 'Choose file…'
          }}
        />
      </section>

      <div className="divider" />

      {/* Method */}
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Method</h3>
        <div className={styles.methodGrid}>
          {Object.entries(METHOD_DESCRIPTIONS).map(([m, desc]) => (
            <button
              key={m}
              id={`method-${m}`}
              className={`${styles.methodCard} ${method === m ? styles.methodActive : ''}`}
              onClick={() => setMethod(m)}
              title={desc}
            >
              <span className={styles.methodName}>{m}</span>
              <span className={styles.methodDesc}>{desc}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="divider" />

      {/* Parameters */}
      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Parameters</h3>

        <SliderParam
          id="top-pct"
          label="Flag top %"
          value={topPct}
          min={0.5} max={20} step={0.5}
          onChange={setTopPct}
        />
        <SliderParam
          id="k-param"
          label="Neighbours k"
          value={k}
          min={3} max={15} step={1}
          onChange={setK}
        />
        <SliderParam
          id="npcs-param"
          label="PCs"
          value={nPcs}
          min={10} max={50} step={1}
          onChange={setNPcs}
        />

        <label className="form-label" style={{ marginTop: 12 }}>PubMed Context</label>
        <input
          id="context-input"
          type="text"
          className="form-input"
          value={context}
          onChange={e => onContext(e.target.value)}
          placeholder="e.g. brain, tumor, liver"
        />
      </section>

      <button
        id="run-btn"
        className={`btn btn-primary ${styles.runBtn}`}
        onClick={handleRun}
        disabled={running}
      >
        {running ? (
          <>
            <Spinner />
            Running…
          </>
        ) : (
          <>
            <span>▶</span>
            Run Analysis
          </>
        )}
      </button>
    </div>
  )
}

function SliderParam({ id, label, value, min, max, step, onChange }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <label className="form-label" style={{ margin: 0 }}>{label}</label>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--purple-light)', fontFamily: 'var(--font-mono)' }}>
          {value}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="form-range"
        min={min} max={max} step={step}
        value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
      />
    </div>
  )
}

function Spinner() {
  return (
    <span style={{
      display: 'inline-block',
      width: 14, height: 14,
      border: '2px solid rgba(255,255,255,0.3)',
      borderTopColor: 'white',
      borderRadius: '50%',
      animation: 'spin 0.7s linear infinite',
    }} />
  )
}
