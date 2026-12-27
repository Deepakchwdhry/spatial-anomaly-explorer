import { useState } from 'react'
import styles from './GeneTable.module.css'

export default function GeneTable({ genes, selected, onSelect }) {
  const [sort, setSort] = useState({ col: 'score', dir: -1 })

  function toggleSort(col) {
    setSort(s => ({ col, dir: s.col === col ? -s.dir : -1 }))
  }

  const sorted = [...genes].sort((a, b) => sort.dir * (b[sort.col] - a[sort.col]))

  return (
    <div>
      <div className={styles.header}>
        <h2 className={styles.title}>
          <span>🧬</span> DE Genes
        </h2>
        <span className="badge badge-purple">{genes.length} significant</span>
      </div>
      <p className={styles.hint}>Wilcoxon · anomalous vs normal · Click to map &amp; look up PubMed</p>

      {genes.length === 0 ? (
        <div className="empty-state" style={{ padding: '24px 0' }}>
          <div className="empty-state-icon">🔍</div>
          <p>No significant DE genes at current settings.</p>
          <p style={{ fontSize: 11 }}>Try increasing Flag % or lowering PCs.</p>
        </div>
      ) : (
        <table className="data-table" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th style={{ width: 40 }}>#</th>
              <SortTh col="gene" label="Gene" sort={sort} onSort={toggleSort} style={{ minWidth: 90 }} />
              <SortTh col="lfc" label="log₂FC" sort={sort} onSort={toggleSort} />
              <SortTh col="padj" label="adj. p" sort={sort} onSort={toggleSort} />
              <SortTh col="score" label="Score" sort={sort} onSort={toggleSort} />
            </tr>
          </thead>
          <tbody>
            {sorted.map((g, i) => {
              const isSelected = selected?.gene === g.gene
              const barWidth = Math.min(80, (g.lfc / 5) * 80)
              return (
                <tr
                  key={g.gene}
                  id={`gene-row-${g.gene}`}
                  className={`clickable ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelect(g)}
                >
                  <td style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                    {i + 1}
                  </td>
                  <td>
                    <span className={styles.geneName}>{g.gene}</span>
                    {isSelected && <span className="badge badge-purple" style={{ marginLeft: 6, fontSize: 9 }}>selected</span>}
                  </td>
                  <td>
                    <div className={styles.lfcCell}>
                      <span className={styles.lfcValue}>{g.lfc.toFixed(2)}</span>
                      <div className={styles.lfcBar} style={{ width: barWidth }} />
                    </div>
                  </td>
                  <td>
                    <span className={g.padj < 0.001 ? styles.padjHot : styles.padjWarm}>
                      {g.padj < 0.001 ? g.padj.toExponential(1) : g.padj.toFixed(4)}
                    </span>
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-secondary)' }}>
                    {g.score.toFixed(1)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}

function SortTh({ col, label, sort, onSort, style }) {
  const active = sort.col === col
  return (
    <th
      style={{ cursor: 'pointer', userSelect: 'none', ...style }}
      onClick={() => onSort(col)}
    >
      <span style={{ color: active ? 'var(--purple-light)' : undefined }}>
        {label} {active ? (sort.dir === -1 ? '↓' : '↑') : ''}
      </span>
    </th>
  )
}
