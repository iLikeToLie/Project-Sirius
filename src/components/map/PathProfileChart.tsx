import { memo, useMemo } from 'react';
import { CategoryScale, Chart as ChartJS, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js';
import { Line } from 'react-chartjs-2';
import type { GroundAt } from '../../lib/elevation';
import type { LatLon } from '../../lib/geo';
import { SPEED_OF_LIGHT_MPS } from '../../lib/rf';
import { buildProfile, bullingtonLossDb, earthBulgeM, fresnelRadiusM } from '../../lib/propagation';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

type End = LatLon & { aglM: number; mount?: 'roof' | 'street' };

const MONO_FONT = { family: '"SFMono-Regular","Cascadia Code","JetBrains Mono",Menlo,Consolas,monospace' };

const CHART_OPTIONS = {
  responsive: true, maintainAspectRatio: false, animation: false, spanGaps: false,
  interaction: { mode: 'index', intersect: false },
  plugins: { legend: { labels: { color: '#8ea0bf', boxWidth: 14, font: { ...MONO_FONT, size: 11 } } } },
  scales: {
    x: { title: { display: true, text: 'Distance from Tx (km)', color: '#8ea0bf', font: MONO_FONT }, ticks: { color: '#8ea0bf', font: MONO_FONT, maxTicksLimit: 8 }, grid: { color: 'rgba(39,52,74,.6)' } },
    y: { title: { display: true, text: 'Elevation (m)', color: '#8ea0bf', font: MONO_FONT }, ticks: { color: '#8ea0bf', font: MONO_FONT }, grid: { color: 'rgba(39,52,74,.6)' } },
  },
} as const;

const sameEnd = (a: End, b: End) => a.lat === b.lat && a.lon === b.lon && a.aglM === b.aglM && a.mount === b.mount;

/** Ground (with Earth bulge), buildings when on, direct ray and the 60 % first Fresnel envelope along the Tx→Rx path. */
export const PathProfileChart = memo(function PathProfileChart({ tx, rx, groundAt, frequencyGhz }: { tx: End; rx: End; groundAt: GroundAt; frequencyGhz: number }) {
  const chart = useMemo(() => {
    const profile = buildProfile(tx, rx, groundAt, 30, { from: tx.mount === 'street', to: rx.mount === 'street' });
    if (!profile) return null;
    const { distancesM: d, groundM, buildingM } = profile;
    const terrainM = buildingM ? groundM.map((g, i) => g - buildingM[i]) : groundM;
    const length = d[d.length - 1];
    const txElev = groundM[0] + tx.aglM, rxElev = groundM[groundM.length - 1] + rx.aglM;
    const wavelength = SPEED_OF_LIGHT_MPS / (frequencyGhz * 1e9);
    const ray = Array.from(d, (x) => txElev + (rxElev - txElev) * x / length);
    const f1 = Array.from(d, (x) => 0.6 * fresnelRadiusM(x, length - x, wavelength));
    const worst = bullingtonLossDb(profile, txElev, rxElev, frequencyGhz).worstIndex;
    const point = (value: number, i: number) => (i === worst ? value : null);
    return {
      labels: Array.from(d, (x) => (x / 1000).toFixed(2)),
      datasets: [
        { label: 'Ground + Earth bulge', data: Array.from(terrainM), borderColor: '#ffb347', backgroundColor: 'rgba(255,179,71,.14)', fill: 'origin', pointRadius: 0, borderWidth: 1.5 },
        ...(buildingM ? [{ label: 'Buildings', data: Array.from(groundM), borderColor: '#8ea0bf', backgroundColor: 'rgba(142,160,191,.35)', fill: '-1', pointRadius: 0, borderWidth: 1, stepped: true }] : []),
        { label: 'Ground', data: Array.from(terrainM, (g, i) => g - earthBulgeM(d[i], length - d[i])), borderColor: 'rgba(255,179,71,.5)', borderDash: [3, 3], fill: false, pointRadius: 0, borderWidth: 1 },
        { label: 'Direct ray', data: ray, borderColor: '#34d399', fill: false, pointRadius: 0, borderWidth: 2 },
        { label: '60% Fresnel zone', data: ray.map((y, i) => y - f1[i]), borderColor: '#72b7ff', borderDash: [5, 4], fill: false, pointRadius: 0, borderWidth: 1.5 },
        { label: 'Worst obstruction', data: Array.from(groundM, (g, i) => point(g, i)), borderColor: '#ff6b6b', backgroundColor: '#ff6b6b', showLine: false, pointRadius: 6, fill: false },
      ],
    };
  }, [tx.lat, tx.lon, tx.aglM, tx.mount, rx.lat, rx.lon, rx.aglM, rx.mount, groundAt, frequencyGhz]);

  if (!chart) return <p className="field-note">Path profile unavailable: ground elevation for this path has not loaded.</p>;
  return (
    <div className="path-profile" role="img" aria-label="Path profile: ground, buildings, direct ray and Fresnel zone between transmitter and receiver">
      <Line
        data={chart}
        options={CHART_OPTIONS as never}
      />
    </div>
  );
}, (a, b) => sameEnd(a.tx, b.tx) && sameEnd(a.rx, b.rx) && a.groundAt === b.groundAt && a.frequencyGhz === b.frequencyGhz);
