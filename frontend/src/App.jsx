import { useState } from 'react'
import Header from './components/Header.jsx'
import Sidebar from './components/Sidebar.jsx'
import SpotMap from './components/SpotMap.jsx'
import GeneTable from './components/GeneTable.jsx'
import LiteraturePanel from './components/LiteraturePanel.jsx'
import ClusterTable from './components/ClusterTable.jsx'
import BenchmarkPanel from './components/BenchmarkPanel.jsx'
import ProgressBar from './components/ProgressBar.jsx'
import './App.css'

export default function App() {
  const [tab, setTab] = useState('analysis')   // 'analysis' | 'benchmark'
  const [result, setResult] = useState(null)
  const [job, setJob] = useState(null)          // {status, progress, message}
  const [selectedGene, setSelectedGene] = useState(null)
  const [colorBy, setColorBy] = useState('score')
  const [context, setContext] = useState('brain')

  function handleJobDone(res) {
    setResult(res)
    setSelectedGene(null)
    setColorBy('score')
  }

  return (
    <div className="app-shell">
      <Header tab={tab} onTab={setTab} />

      {tab === 'analysis' ? (
        <div className="app-body">
          {/* ── Left sidebar ── */}
          <aside className="app-sidebar">
            <Sidebar
              context={context}
              onContext={setContext}
              onJobStart={() => { setJob({ status: 'running', progress: 0.1, message: 'Starting…' }); setResult(null) }}
              onJobProgress={(j) => setJob(j)}
              onJobDone={handleJobDone}
              onJobError={(msg) => setJob({ status: 'error', message: msg })}
            />
            {job && (
              <div style={{ marginTop: 12 }}>
                <ProgressBar status={job.status} progress={job.progress} message={job.message} />
              </div>
            )}
          </aside>

          {/* ── Main content ── */}
          <main className="app-main">
            {result ? (
              <div className="fade-in">
                {/* Stats bar */}
                <div className="stats-bar glass-card" style={{ padding: '16px 24px', marginBottom: 16 }}>
                  <div className="stats-bar-inner">
                    <StatPill value={result.n_spots} label="Total Spots" color="cyan" />
                    <StatPill value={result.n_flagged} label="Flagged Anomalous" color="purple" />
                    <StatPill
                      value={`${((result.n_flagged / result.n_spots) * 100).toFixed(1)}%`}
                      label="Anomaly Rate"
                      color={result.n_flagged / result.n_spots > 0.1 ? 'red' : 'green'}
                    />
                    <StatPill value={result.genes.length} label="DE Genes" color="cyan" />
                  </div>
                  {/* Colour-by selector */}
                  <div className="colorby-row">
                    <label className="form-label" style={{ margin: 0, marginRight: 8 }}>Colour by</label>
                    <select
                      className="form-select"
                      style={{ width: 240 }}
                      value={colorBy}
                      onChange={e => setColorBy(e.target.value)}
                    >
                      <option value="score">Anomaly Score</option>
                      <option value="flag">Anomalous / Normal</option>
                      <option value="cluster">Cluster</option>
                      {result.genes.map(g => (
                        <option key={g.gene} value={g.gene}>Gene: {g.gene}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Spatial map */}
                <div className="glass-card" style={{ marginBottom: 16 }}>
                  <SpotMap result={result} colorBy={colorBy} />
                </div>

                {/* Bottom two-column grid */}
                <div className="bottom-grid">
                  <div className="glass-card" style={{ padding: 20 }}>
                    <GeneTable
                      genes={result.genes}
                      selected={selectedGene}
                      onSelect={(g) => { setSelectedGene(g); setColorBy(g.gene) }}
                    />
                  </div>
                  <div className="glass-card" style={{ padding: 20 }}>
                    <LiteraturePanel gene={selectedGene?.gene} context={context} />
                    <div className="divider" style={{ margin: '20px 0' }} />
                    <ClusterTable clusters={result.clusters} />
                  </div>
                </div>
              </div>
            ) : (
              <div className="empty-state" style={{ minHeight: 500 }}>
                <div className="empty-state-icon">🔬</div>
                <h3 style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>No analysis yet</h3>
                <p style={{ color: 'var(--text-muted)', maxWidth: 340, lineHeight: 1.6 }}>
                  Choose a dataset and method in the sidebar, then click <strong>Run Analysis</strong>.
                </p>
              </div>
            )}
          </main>
        </div>
      ) : (
        <div className="benchmark-shell">
          <BenchmarkPanel />
        </div>
      )}
    </div>
  )
}

function StatPill({ value, label, color }) {
  const colors = {
    cyan: 'var(--cyan)',
    purple: 'var(--purple-light)',
    green: 'var(--success)',
    red: 'var(--error)',
  }
  return (
    <div className="stat-pill">
      <span className="stat-value" style={{ color: colors[color] || 'var(--text-primary)' }}>{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  )
}
