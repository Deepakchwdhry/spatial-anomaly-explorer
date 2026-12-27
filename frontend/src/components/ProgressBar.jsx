import styles from './ProgressBar.module.css'

export default function ProgressBar({ status, progress = 0, message = '' }) {
  if (!status) return null
  const pct = Math.round((progress || 0) * 100)
  const isError = status === 'error'
  const isDone = status === 'done'

  return (
    <div className={`${styles.wrap} ${isError ? styles.error : ''} ${isDone ? styles.done : ''}`}>
      <div className={styles.topRow}>
        <span className={styles.statusIcon}>
          {isError ? '❌' : isDone ? '✅' : '⏳'}
        </span>
        <span className={styles.message}>{message || (isDone ? 'Analysis complete' : 'Processing…')}</span>
        <span className={styles.pct}>{pct}%</span>
      </div>
      <div className={styles.track}>
        <div
          className={`${styles.bar} ${isError ? styles.barError : ''}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}
