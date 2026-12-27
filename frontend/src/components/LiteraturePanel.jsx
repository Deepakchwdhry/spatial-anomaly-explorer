import { useEffect, useState } from 'react'
import styles from './LiteraturePanel.module.css'

export default function LiteraturePanel({ gene, context }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!gene) { setData(null); setError(null); return }
    setLoading(true)
    setData(null)
    setError(null)

    fetch(`/api/literature?gene=${encodeURIComponent(gene)}&context=${encodeURIComponent(context || 'brain')}`)
      .then(r => r.ok ? r.json() : r.json().then(e => Promise.reject(e.detail)))
      .then(d => { setData(d); setLoading(false) })
      .catch(e => { setError(String(e)); setLoading(false) })
  }, [gene, context])

  return (
    <div>
      <div className={styles.header}>
        <h2 className={styles.title}><span>📚</span> Literature Context</h2>
        {gene && <span className={`badge badge-cyan ${styles.geneBadge}`}>{gene}</span>}
      </div>

      {!gene && (
        <div className="empty-state" style={{ padding: '20px 0' }}>
          <div className="empty-state-icon">👆</div>
          <p>Click a gene to search PubMed</p>
        </div>
      )}

      {loading && (
        <div className={styles.loadingWrap}>
          {[...Array(3)].map((_, i) => (
            <div key={i} className={`skeleton ${styles.skeletonRow}`} style={{ width: `${85 - i * 12}%` }} />
          ))}
        </div>
      )}

      {error && (
        <div className={styles.errorBox}>
          <span>⚠️</span> {error}
        </div>
      )}

      {data && !loading && (
        <div className="fade-in">
          {/* Concept chips */}
          {data.concepts.length > 0 && (
            <div className={styles.concepts}>
              {data.concepts.map(c => (
                <ConceptChip key={c.name} name={c.name} share={c.share} />
              ))}
            </div>
          )}

          {/* Papers */}
          {data.papers.length === 0 ? (
            <p className={styles.noResults}>No papers found for <strong>{gene}</strong>.</p>
          ) : (
            <div className={styles.papers}>
              {data.papers.map((p, i) => (
                <div key={p.pmid || i} className={styles.paper}>
                  <a
                    href={`https://pubmed.ncbi.nlm.nih.gov/${p.pmid}`}
                    target="_blank"
                    rel="noreferrer"
                    className={styles.paperTitle}
                  >
                    {p.title}
                  </a>
                  {p.sentences.slice(0, 1).map((s, si) => (
                    <p key={si} className={styles.excerpt}>&ldquo;{s}&rdquo;</p>
                  ))}
                </div>
              ))}
            </div>
          )}

          <p className={styles.backendNote}>
            Scoring: <span className={`badge ${data.backend === 'scibert' ? 'badge-purple' : 'badge-cyan'}`}>
              {data.backend}
            </span>
          </p>
        </div>
      )}
    </div>
  )
}

function ConceptChip({ name, share }) {
  const pct = Math.round(share * 100)
  return (
    <div className={styles.chip}>
      <span className={styles.chipName}>{name}</span>
      <div className={styles.chipBarWrap}>
        <div className={styles.chipBar} style={{ width: `${pct}%` }} />
      </div>
      <span className={styles.chipPct}>{pct}%</span>
    </div>
  )
}
