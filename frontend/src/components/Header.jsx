import styles from './Header.module.css'

const NAV_ITEMS = [
  { id: 'analysis', icon: '🔬', label: 'Analysis' },
  { id: 'benchmark', icon: '📊', label: 'Benchmark' },
]

export default function Header({ tab, onTab }) {
  return (
    <header className={styles.header}>
      {/* Brand */}
      <div className={styles.brand}>
        <div className={styles.brandIcon}>
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <circle cx="11" cy="11" r="10" stroke="url(#g1)" strokeWidth="1.5" />
            <circle cx="11" cy="11" r="4" fill="url(#g1)" opacity="0.8" />
            <circle cx="5" cy="7" r="2" fill="#06b6d4" opacity="0.7" />
            <circle cx="17" cy="15" r="1.5" fill="#7c3aed" opacity="0.9" />
            <circle cx="15" cy="6" r="1" fill="#ec4899" opacity="0.8" />
            <defs>
              <linearGradient id="g1" x1="0" y1="0" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                <stop stopColor="#7c3aed" />
                <stop offset="1" stopColor="#06b6d4" />
              </linearGradient>
            </defs>
          </svg>
        </div>
        <div>
          <h1 className={styles.brandName}>
            Spatial <span className="text-gradient">Anomaly</span> Explorer
          </h1>
          <p className={styles.brandSub}>
            Spot-level outlier detection · DE genes · Literature context
          </p>
        </div>
      </div>

      {/* Nav tabs */}
      <nav className={styles.nav}>
        {NAV_ITEMS.map(({ id, icon, label }) => (
          <button
            key={id}
            id={`nav-${id}`}
            className={`${styles.navBtn} ${tab === id ? styles.active : ''}`}
            onClick={() => onTab(id)}
          >
            <span>{icon}</span>
            <span>{label}</span>
            {tab === id && <span className={styles.activeDot} />}
          </button>
        ))}
      </nav>

      {/* Right: version badge */}
      <div className={styles.right}>
        <span className="badge badge-purple">v2.0</span>
        <a
          href="https://github.com"
          target="_blank"
          rel="noreferrer"
          className={styles.ghLink}
          title="GitHub"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
          </svg>
        </a>
      </div>
    </header>
  )
}
