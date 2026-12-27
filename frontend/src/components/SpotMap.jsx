import { useEffect, useRef } from 'react'
import Plotly from 'plotly.js-dist-min'
import styles from './SpotMap.module.css'

const COLORSCALES = {
  score:   [[0, '#0f172a'], [0.3, '#7c3aed'], [0.6, '#06b6d4'], [0.85, '#f59e0b'], [1, '#ef4444']],
  flag:    [[0, '#1e2433'], [1, '#7c3aed']],
  cluster: 'Viridis',
}

export default function SpotMap({ result, colorBy }) {
  const plotRef = useRef(null)

  useEffect(() => {
    if (!result || !plotRef.current) return
    const { spots, expr } = result
    const { x, y, id, score, anomaly, cluster, all_scores } = spots

    // Determine colour values & scale
    let c, cs
    if (colorBy === 'score') {
      c = score
      cs = COLORSCALES.score
    } else if (colorBy === 'flag') {
      c = anomaly.map(v => +v)
      cs = COLORSCALES.flag
    } else if (colorBy === 'cluster') {
      c = cluster.map(Number)
      cs = COLORSCALES.cluster
    } else if (colorBy in (all_scores || {})) {
      c = all_scores[colorBy]
      cs = COLORSCALES.score
    } else if (expr && colorBy in expr) {
      c = expr[colorBy]
      cs = [[0, '#0f172a'], [0.5, '#1f6f6b'], [1, '#22d3ee']]
    } else {
      c = score
      cs = COLORSCALES.score
    }

    // Hover text
    const hovertext = id.map((sid, i) =>
      `<b>${sid}</b><br>Score: ${score[i].toFixed(3)}<br>${anomaly[i] ? '🔴 Anomalous' : '⚪ Normal'}<br>Cluster: ${cluster[i]}`
    )

    const markerSize = Math.max(4, Math.min(10, 3000 / Math.sqrt(id.length)))

    const trace = {
      type: 'scatter',
      mode: 'markers',
      x,
      y,
      text: hovertext,
      hoverinfo: 'text',
      marker: {
        color: c,
        colorscale: cs,
        size: markerSize,
        opacity: 0.9,
        colorbar: {
          thickness: 12,
          len: 0.65,
          x: 1.01,
          tickfont: { color: '#94a3b8', size: 10, family: 'JetBrains Mono' },
          bgcolor: 'rgba(0,0,0,0)',
          bordercolor: 'rgba(255,255,255,0.1)',
        },
        line: { width: anomaly.map(a => a ? 1.5 : 0), color: '#f59e0b' },
      },
    }

    const layout = {
      margin: { l: 10, r: 60, t: 10, b: 10 },
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      xaxis: { visible: false, scaleanchor: 'y' },
      yaxis: { visible: false, autorange: 'reversed' },
      font: { family: 'Inter', color: '#94a3b8' },
      hoverlabel: {
        bgcolor: '#1e2433',
        bordercolor: 'rgba(124,58,237,0.5)',
        font: { color: '#e2e8f0', family: 'Inter', size: 12 },
      },
    }

    const config = {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ['lasso2d', 'select2d'],
    }

    Plotly.react(plotRef.current, [trace], layout, config)
  }, [result, colorBy])

  return (
    <div className={styles.wrap}>
      <div className={styles.title}>
        <span>🗺</span>
        <h2>Spatial Map</h2>
        <span className={styles.subtitle}>
          {result ? `${result.n_spots} spots · ${result.method}` : ''}
        </span>
      </div>
      <div ref={plotRef} className={styles.plot} id="spot-map-plot" />
    </div>
  )
}
