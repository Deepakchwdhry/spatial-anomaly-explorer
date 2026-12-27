import styles from './ClusterTable.module.css'

export default function ClusterTable({ clusters }) {
  return (
    <div>
      <div className={styles.header}>
        <h2 className={styles.title}><span>🗂</span> Domain Check</h2>
      </div>
      <p className={styles.hint}>
        If one cluster is &gt;50% flagged, the "anomaly" may be a real tissue domain.
      </p>
      <table className="data-table" style={{ marginTop: 10 }}>
        <thead>
          <tr>
            <th>Cluster</th>
            <th>Spots</th>
            <th>Flagged</th>
            <th style={{ minWidth: 80 }}>Rate</th>
          </tr>
        </thead>
        <tbody>
          {clusters.map(c => {
            const pct = (c.frac * 100).toFixed(0)
            const isHot = c.frac > 0.5
            return (
              <tr key={c.cluster}>
                <td>
                  <span className={`badge ${isHot ? 'badge-red' : 'badge-cyan'}`}>
                    C{c.cluster}
                  </span>
                </td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{c.spots}</td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{c.flagged}</td>
                <td>
                  <div className={styles.rateCell}>
                    <div className={styles.rateBarWrap}>
                      <div
                        className={styles.rateBar}
                        style={{
                          width: `${c.frac * 100}%`,
                          background: isHot
                            ? 'linear-gradient(90deg, #ef4444, #f97316)'
                            : 'linear-gradient(90deg, #7c3aed, #06b6d4)',
                        }}
                      />
                    </div>
                    <span className={styles.ratePct} style={{ color: isHot ? 'var(--error)' : 'var(--text-secondary)' }}>
                      {pct}%
                    </span>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
