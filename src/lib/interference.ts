import type { MapScenario, ScreeningStatus, Sensor } from '../types';
import { effectiveObjective, receiverSummary, worstLink, type PairResult } from './sensors';
import { SG_BOUNDS, toLocalM } from './geo';
import { formatNumber } from './rf';
import { bearingDeg, effectiveGainDbi, maxTxPowerForEirp, normAzimuth, patternLossDb, resolveAntenna } from './antenna';

type InterferenceStatus = 'Possible interference' | 'Marginal interference' | 'Below interference threshold';

export interface Contributor { txId: string; powerDbm: number; share: number }
export interface LinkAssessment { txId: string; status: ScreeningStatus; ciDb: number }
export interface ReceiverAssessment {
  rxId: string;
  aggregate: boolean;
  thresholdDbm: number;
  marginDb: number;
  limitDbm: number;
  interferenceDbm: number;
  status: InterferenceStatus;
  contributors: Contributor[];
  unknownPaths: number;
  links: LinkAssessment[];
}

export const effectiveMarginDb = (map: MapScenario, rx: Sensor): number =>
  rx.protectionMarginDb === 'default' ? map.protectionMarginDb : rx.protectionMarginDb;

export const usesAggregate = (map: MapScenario, rx: Sensor): boolean =>
  map.aggregateInterference === 'always' ||
  (map.aggregateInterference === 'objective' && effectiveObjective(map, rx) === 'avoidance');

/** Sum in linear power, scaled by the strongest term to avoid numeric overflow. */
export function sumDbm(powers: number[]): number {
  const finite = powers.filter(Number.isFinite);
  if (!finite.length) return -Infinity;
  const peak = finite.reduce((a, b) => Math.max(a, b), -Infinity);
  return peak + 10 * Math.log10(finite.reduce((sum, p) => sum + 10 ** ((p - peak) / 10), 0));
}

const verdict = (power: number, threshold: number, margin: number): InterferenceStatus =>
  power >= threshold ? 'Possible interference' : power > threshold - margin ? 'Marginal interference' : 'Below interference threshold';

export function pairVerdict(p: Pick<PairResult, 'elevationKnown' | 'result'>, rx: Pick<Sensor, 'interferenceThresholdDbm'>, marginDb: number): InterferenceStatus | 'Invalid input' {
  if (!p.elevationKnown || !p.result.valid || !Number.isFinite(p.result.receivedPowerDbm) ||
    !Number.isFinite(rx.interferenceThresholdDbm) || !Number.isFinite(marginDb) || marginDb < 0) return 'Invalid input';
  return verdict(p.result.receivedPowerDbm, rx.interferenceThresholdDbm, marginDb);
}

/** Rank usable interferers by received power and keep unusable paths available for inspection. */
export function rankInterferers(pairs: PairResult[], rxId: string): { known: PairResult[]; unknown: PairResult[] } {
  const known: PairResult[] = [], unknown: PairResult[] = [];
  for (const p of pairs) {
    if (p.rxId !== rxId || p.intended) continue;
    if (p.elevationKnown && p.result.valid && Number.isFinite(p.result.receivedPowerDbm)) known.push(p);
    else unknown.push(p);
  }
  known.sort((a, b) => b.result.receivedPowerDbm - a.result.receivedPowerDbm || a.txName.localeCompare(b.txName) || a.txId.localeCompare(b.txId));
  return { known, unknown };
}

export function assessReceiver(map: MapScenario, rx: Sensor, pairs: PairResult[]): ReceiverAssessment {
  const { known, unknown } = rankInterferers(pairs, rx.id);
  const aggregate = usesAggregate(map, rx);
  const total = sumDbm(known.map((p) => p.result.receivedPowerDbm));
  const interferenceDbm = aggregate ? total : known[0]?.result.receivedPowerDbm ?? -Infinity;
  const marginDb = effectiveMarginDb(map, rx);
  // Compute shares from scaled linear powers so equal contributors have equal shares.
  const peak = known[0]?.result.receivedPowerDbm ?? 0;
  const weights = known.map((p) => 10 ** ((p.result.receivedPowerDbm - peak) / 10));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const links = receiverSummary(pairs, rx.id).links.map((p): LinkAssessment => {
    const ciDb = interferenceDbm === -Infinity ? Infinity : p.result.receivedPowerDbm - interferenceDbm;
    const status = p.elevationKnown && p.result.valid &&
      (p.result.status === 'Acceptable link' || p.result.status === 'Weak link') && ciDb < rx.requiredCiDb
      ? 'Interfered link' : p.result.status;
    return { txId: p.txId, status, ciDb };
  });
  return {
    rxId: rx.id, aggregate, thresholdDbm: rx.interferenceThresholdDbm, marginDb,
    limitDbm: rx.interferenceThresholdDbm - marginDb, interferenceDbm,
    status: verdict(interferenceDbm, rx.interferenceThresholdDbm, marginDb),
    contributors: known.map((p, i) => ({ txId: p.txId, powerDbm: p.result.receivedPowerDbm, share: weights[i] / weightSum })),
    unknownPaths: unknown.filter((p) => !p.elevationKnown).length,
    links,
  };
}

export function assessAll(map: MapScenario, pairs: PairResult[]): Map<string, ReceiverAssessment> {
  return new Map(map.sensors.filter((s) => s.role === 'rx').map((rx) => [rx.id, assessReceiver(map, rx, pairs)]));
}

/** Select using assessed statuses while retaining the original pair and its raw RF result. */
export function worstAssessedLink(assessment: ReceiverAssessment, links: PairResult[]): PairResult | undefined {
  const statuses = new Map(assessment.links.map((l) => [l.txId, l.status]));
  const assessed = links.map((p) => ({ ...p, result: { ...p.result, status: statuses.get(p.txId) ?? p.result.status } }));
  const worst = worstLink(assessed);
  return worst ? links.find((p) => p.txId === worst.txId && p.rxId === worst.rxId) : undefined;
}

export interface TransmitterPowerRange {
  maxDbm: number;
  receiverMaxDbm: number;
  limitedBy: string | null;
  limitKind: 'threshold' | 'ci' | 'eirp' | null;
  minDbm: number | null;
  minFor: string | null;
  unknownPaths: number;
}

/** Power left for one source after subtracting the other sources in linear units. */
function remainingPowerDbm(limit: number, others: number): number {
  if (others === -Infinity) return limit;
  if (others >= limit) return -Infinity;
  return limit + 10 * Math.log10(-Math.expm1((others - limit) * Math.LN10 / 10));
}

export interface Mitigation {
  kind: 'power' | 'rotate' | 'distance' | 'frequency' | 'polarization';
  txId: string;
  deltaDb: number;
  text: string;
  estimate: boolean;
  /** rotate only: the transmitter's new azimuth in degrees, [0, 360). */
  azimuthDeg?: number;
}

export const PLACEMENT = { unsafe: 0, marginal: 1, safe: 2, recommended: 3, unknown: 255 } as const;
interface PlacementVictimPower { powerDbm: number; limitDbm: number; thresholdDbm: number; exclusiveThresholdDbm?: number }
interface PlacementServedPower { powerDbm: number; requiredDbm: number; uncertain: boolean }

/** Protected-limit and C/I equality are safe; raw interference-threshold equality is flagged. */
export function placementClass(victims: PlacementVictimPower[], served: PlacementServedPower[]): number {
  if (victims.some(v => !Number.isFinite(v.powerDbm) || Number.isNaN(v.limitDbm) || Number.isNaN(v.thresholdDbm)) ||
      served.some(s => !Number.isFinite(s.powerDbm) || !Number.isFinite(s.requiredDbm))) return PLACEMENT.unknown;
  if (victims.some(v => v.powerDbm > v.thresholdDbm)) return PLACEMENT.unsafe;
  if (victims.some(v => v.powerDbm > v.limitDbm || v.powerDbm >= (v.exclusiveThresholdDbm ?? Infinity))) return PLACEMENT.marginal;
  return served.every(s => !s.uncertain && s.powerDbm >= s.requiredDbm) ? PLACEMENT.recommended : PLACEMENT.safe;
}

/** Fixed allowance excluding the moving path. thresholdOnly omits C/I to identify the exclusive raw threshold. */
export function placementAllowance(map: MapScenario, rx: Sensor, txId: string, pairs: PairResult[], marginDb: number, thresholdOnly = false): number {
  const fixed = pairs.filter(p => p.rxId === rx.id && p.txId !== txId);
  if (fixed.some(p => !p.elevationKnown || !p.result.valid || !Number.isFinite(p.result.receivedPowerDbm))) return NaN;
  const desired = !thresholdOnly && effectiveObjective(map, rx) === 'desired' ? fixed.filter(p => p.intended) : [];
  const ci = desired.reduce((limit, p) => Math.min(limit, p.result.receivedPowerDbm - rx.requiredCiDb), Infinity);
  const limit = Math.min(rx.interferenceThresholdDbm - marginDb, ci);
  const powers = fixed.filter(p => !p.intended).map(p => p.result.receivedPowerDbm);
  if (usesAggregate(map, rx)) return remainingPowerDbm(limit, sumDbm(powers));
  // An already violated fixed path cannot be repaired by moving this transmitter.
  return powers.some(p => thresholdOnly ? p >= limit : p > limit) ? -Infinity : limit;
}

/**
 * Smallest azimuth change (1 degree steps, clockwise first on ties) of a Sector transmitter that clears the
 * victim and keeps everything else it serves. The power change is the Tx-end pattern-loss difference only,
 * at the stored bearing and elevation of each pair (PairResult.pattern.txElevDeg), so it is exact, not an estimate.
 */
function rotateSuggestion(map: MapScenario, tx: Sensor, rx: Sensor, pairs: PairResult[], limit: number): { changeDeg: number; azimuthDeg: number; interferenceDbm: number } | null {
  const antenna = resolveAntenna(map, tx);
  if (antenna.kind === 'omni') return null;
  const mine = pairs.filter(p => p.txId === tx.id);
  const sensorOf = (id: string) => map.sensors.find(s => s.id === id);
  const valid = (p: PairResult) => p.elevationKnown && p.result.valid && Number.isFinite(p.result.receivedPowerDbm);
  const interferenceAt = (r: Sensor, shifted: Map<PairResult, number>) => {
    const powers = pairs.filter(p => p.rxId === r.id && !p.intended && valid(p)).map(p => shifted.get(p) ?? p.result.receivedPowerDbm);
    return usesAggregate(map, r) ? sumDbm(powers) : powers.reduce((m, v) => Math.max(m, v), -Infinity);
  };
  const EPS = 1e-9;
  for (let k = 1; k <= 180; k++) {
    for (const sign of k === 180 ? [1] : [1, -1]) {
      const azimuth = normAzimuth(antenna.azimuthDeg + sign * k);
      const turned = { ...antenna, azimuthDeg: azimuth };
      const shifted = new Map<PairResult, number>();
      for (const p of mine) {
        const target = sensorOf(p.rxId);
        if (!target || !valid(p)) continue;
        const el = Number.isFinite(p.pattern.txElevDeg) ? p.pattern.txElevDeg : 0;
        shifted.set(p, p.result.receivedPowerDbm + p.pattern.txDb - patternLossDb(turned, bearingDeg(tx, target), el));
      }
      const victimNow = interferenceAt(rx, shifted);
      if (!(victimNow <= limit)) continue;
      let ok = true;
      for (const [p, power] of shifted) {
        const target = sensorOf(p.rxId)!;
        if (p.rxId === rx.id) continue;
        const old = p.result.receivedPowerDbm;
        if (p.intended) {
          if (power >= old - EPS) continue;
          const others = interferenceAt(target, new Map());
          if (power < target.sensitivityDbm + target.fadeMarginTargetDb || power - others < target.requiredCiDb) { ok = false; break; }
        } else if (power > old) {
          const after = interferenceAt(target, shifted);
          if (after > Math.max(target.interferenceThresholdDbm - effectiveMarginDb(map, target), interferenceAt(target, new Map()))) { ok = false; break; }
        }
      }
      if (ok) return { changeDeg: sign * k, azimuthDeg: azimuth, interferenceDbm: victimNow };
    }
  }
  return null;
}

const mapDiagonal = toLocalM({ lat: SG_BOUNDS.maxLat, lon: SG_BOUNDS.maxLon }, { lat: SG_BOUNDS.minLat, lon: SG_BOUNDS.minLon });
const MAP_DIAGONAL_M = Math.hypot(mapDiagonal.xM, mapDiagonal.yM);

/** Receiver-local advice, holding all other powers and settings fixed. No confident advice from incomplete paths.
 *  A suggested power never exceeds the scenario EIRP limit, when one is given. */
export function mitigations(map: MapScenario, assessment: ReceiverAssessment, pairs: PairResult[], eirpLimitDbm?: number): Mitigation[] {
  const rx = map.sensors.find(s => s.id === assessment.rxId && s.role === 'rx');
  const relevant = pairs.filter(p => p.rxId === assessment.rxId);
  if (!rx || assessment.unknownPaths > 0 || relevant.some(p => !p.elevationKnown || !p.result.valid || !Number.isFinite(p.result.receivedPowerDbm))) return [];

  let limit = assessment.limitDbm;
  let reason = 'protected limit';
  for (const link of assessment.links.filter(l => l.status === 'Interfered link')) {
    const desired = relevant.find(p => p.intended && p.txId === link.txId);
    if (!desired) continue;
    const ciLimit = desired.result.receivedPowerDbm - rx.requiredCiDb;
    if (ciLimit < limit) { limit = ciLimit; reason = 'C/I requirement'; }
  }
  if (!Number.isFinite(limit) || assessment.interferenceDbm <= limit) return [];
  const [strongest, ...rest] = assessment.contributors;
  if (!strongest) return [];
  const tx = map.sensors.find(s => s.id === strongest.txId && s.role === 'tx');
  if (!tx || !Number.isFinite(tx.powerDbm)) return [];
  const name = (id: string) => map.sensors.find(s => s.id === id)?.name ?? id;
  const others = assessment.aggregate ? sumDbm(rest.map(c => c.powerDbm)) : -Infinity;
  const allowed = remainingPowerDbm(limit, others);
  if (allowed === -Infinity) return [{
    kind: 'power', txId: tx.id, deltaDb: Infinity, estimate: false,
    text: `Reducing ${tx.name} alone cannot fix ${rx.name}'s ${reason}; other contributors already reach the limit. Reduce ${rest.map(c => name(c.txId)).join(', ')} as well.`,
  }];

  const reduction = strongest.powerDbm - allowed;
  if (!(reduction > 0) || !Number.isFinite(reduction)) return [];
  // When the EIRP limit allows less than the interference target, suggest the cap instead.
  const capDbm = eirpLimitDbm === undefined ? Infinity : maxTxPowerForEirp(eirpLimitDbm, tx.cableLossDb, effectiveGainDbi(map, tx));
  const powerReduction = Math.max(reduction, tx.powerDbm - capDbm);
  const capBinds = powerReduction > reduction;
  // Round both displayed values toward safety; retain full precision in deltaDb.
  const displayedReduction = Math.ceil(powerReduction * 100) / 100;
  const displayedPower = Math.floor((tx.powerDbm - displayedReduction) * 100) / 100;
  const remaining = !assessment.aggregate ? rest.filter(c => c.powerDbm > limit) : [];
  const note = remaining.length ? ` ${remaining.map(c => name(c.txId)).join(', ')} must also be reduced to clear this receiver's violation.` : '';
  const suggestions: Mitigation[] = [{
    kind: 'power', txId: tx.id, deltaDb: powerReduction, estimate: false,
    text: `Reduce ${tx.name} power by ${formatNumber(displayedReduction, 2)} dB (to ${formatNumber(displayedPower, 2)} dBm) for ${rx.name}'s ${reason}${capBinds ? ' and the EIRP limit' : ''}.${note}`,
  }];
  const rotations = assessment.contributors.flatMap((c) => {
    const t = map.sensors.find(s => s.id === c.txId && s.role === 'tx');
    const r = t && rotateSuggestion(map, t, rx, pairs, limit);
    return t && r ? [{ t, r }] : [];
  }).sort((a, b) => Math.abs(a.r.changeDeg) - Math.abs(b.r.changeDeg));
  for (const { t, r } of rotations) {
    const dir = r.changeDeg > 0 ? 'clockwise' : 'anticlockwise';
    suggestions.push({
      kind: 'rotate', txId: t.id, deltaDb: assessment.interferenceDbm - r.interferenceDbm, estimate: false, azimuthDeg: r.azimuthDeg,
      text: `Rotate ${t.name}'s antenna ${Math.abs(r.changeDeg)}\u00B0 ${dir} (to ${formatNumber(r.azimuthDeg, 0)}\u00B0) for ${rx.name}'s ${reason}.`,
    });
  }
  const path = relevant.find(p => p.txId === tx.id && !p.intended);
  // Pair power already includes the current rejection. The replacement must supply
  // that isolation plus the additional reduction, rather than counting it twice.
  if (path) {
    const requiredRejection = path.rejectionDb + reduction;
    const nonOverlapMhz = (tx.bandwidthMhz + rx.bandwidthMhz) / 2;
    const step = rx.rejectionMask.find(s => s.rejectionDb >= requiredRejection);
    const offsetMhz = map.rejectionModel === 'simple'
      ? (rx.acrDb >= requiredRejection ? nonOverlapMhz : undefined)
      : (step ? Math.max(step.offsetMhz, nonOverlapMhz) : undefined);
    if (offsetMhz !== undefined) {
      const estimate = map.propagationModel === 'terrain';
      suggestions.push({
        kind: 'frequency', txId: tx.id, deltaDb: reduction, estimate,
        text: `Set ${tx.name} centre frequency at least ${formatNumber(Math.ceil(offsetMhz * 100) / 100, 2)} MHz above ${rx.name}'s centre frequency for its ${reason}${estimate ? ' (isolation estimate; terrain may differ)' : ''}.${note}`,
      });
    }
  }
  if (tx.polarization === rx.polarization && reduction <= map.crossPolarDiscriminationDb) {
    const orthogonal = { V: 'H', H: 'V', RHCP: 'LHCP', LHCP: 'RHCP' } as const;
    suggestions.push({
      kind: 'polarization', txId: tx.id, deltaDb: reduction, estimate: false,
      text: `Switch ${tx.name} polarization from ${tx.polarization} to ${orthogonal[tx.polarization]} for ${rx.name}'s ${reason}.${note}`,
    });
  }
  const newDistance = path ? path.distanceM * 10 ** (reduction / 20) : NaN;
  if (path && path.distanceM > 0 && Number.isFinite(newDistance)) {
    const estimate = map.propagationModel === 'terrain';
    suggestions.push({
      kind: 'distance', txId: tx.id, deltaDb: reduction, estimate,
      text: newDistance > MAP_DIAGONAL_M
        ? `Separation alone is not practical (it would need about ${formatNumber(newDistance / 1000, 0)} km).${note}`
        : `Increase ${tx.name} to ${rx.name} separation from ${formatNumber(path.distanceM, 2)} m to ${formatNumber(Math.ceil(newDistance * 100) / 100, 2)} m${estimate ? ' (free-space estimate; terrain may differ)' : ''}.${note}`,
    });
  }
  return suggestions;
}

const knownPairPower = (p: PairResult): boolean =>
  p.elevationKnown && p.result.valid && Number.isFinite(p.result.receivedPowerDbm);

/** Interference at the receiver from fixed, non-intended transmitters. */
export function fixedReceiverInterference(map: MapScenario, rx: Sensor, txId: string, pairs: PairResult[]) {
  const powers: number[] = [], unknown: PairResult[] = [];
  for (const p of pairs) {
    if (p.rxId !== rx.id || p.txId === txId || p.intended) continue;
    if (knownPairPower(p)) powers.push(p.result.receivedPowerDbm);
    else unknown.push(p);
  }
  const aggregate = usesAggregate(map, rx);
  const othersDbm = aggregate ? sumDbm(powers) : powers.reduce((max, power) => Math.max(max, power), -Infinity);
  return { aggregate, othersDbm, unknown };
}

export const servedPowerRequirement = (rx: Sensor, othersDbm: number): number =>
  Math.max(rx.sensitivityDbm + rx.fadeMarginTargetDb, othersDbm + rx.requiredCiDb);

/** Bounds for one transmitter, holding geometry and every other transmitter fixed. */
export function transmitterPowerRange(map: MapScenario, txId: string, pairs: PairResult[], eirpLimitDbm?: number): TransmitterPowerRange {
  const tx = map.sensors.find(s => s.id === txId && s.role === 'tx');
  if (!tx) throw new Error('Power range requires a transmitter in this scenario.');
  const range: TransmitterPowerRange = { maxDbm: Infinity, receiverMaxDbm: Infinity, limitedBy: null, limitKind: null, minDbm: null, minFor: null, unknownPaths: 0 };
  const unknown = new Set<PairResult>();
  const known = (p: PairResult) => {
    const valid = knownPairPower(p);
    if (!valid) unknown.add(p);
    return valid;
  };
  for (const rx of map.sensors.filter(s => s.role === 'rx')) {
    const mine = pairs.filter(p => p.rxId === rx.id);
    const target = mine.find(p => p.txId === txId);
    if (!target || !known(target)) continue;
    const { aggregate, othersDbm: others, unknown: unknownInterferers } = fixedReceiverInterference(map, rx, txId, mine);
    for (const p of unknownInterferers) unknown.add(p);
    if (target.intended) {
      const required = servedPowerRequirement(rx, others);
      const min = tx.powerDbm + required - target.result.receivedPowerDbm;
      if (range.minDbm === null || min > range.minDbm) {
        range.minDbm = min; range.minFor = rx.id;
      }
      continue;
    }
    const allowance = (limit: number) => aggregate ? remainingPowerDbm(limit, others) : others > limit ? -Infinity : limit;
    const margin = effectiveMarginDb(map, rx);
    // At zero margin the threshold itself is interference, so move inside the
    // open boundary before the UI rounds down to its editable tenth of a dB.
    const threshold = allowance(rx.interferenceThresholdDbm - margin - (margin === 0 ? 1e-9 : 0));
    const desired = effectiveObjective(map, rx) === 'desired' ? mine.filter(p => p.intended).filter(known) : [];
    const weakest = desired.reduce((power, p) => Math.min(power, p.result.receivedPowerDbm), Infinity);
    const ci = weakest === Infinity ? Infinity : allowance(weakest - rx.requiredCiDb);
    const max = tx.powerDbm + Math.min(threshold, ci) - target.result.receivedPowerDbm;
    if (max < range.maxDbm) {
      range.maxDbm = max; range.limitedBy = rx.id; range.limitKind = ci < threshold ? 'ci' : 'threshold';
    }
  }
  range.unknownPaths = unknown.size;
  range.receiverMaxDbm = range.maxDbm;
  if (eirpLimitDbm !== undefined) {
    const cap = maxTxPowerForEirp(eirpLimitDbm, tx.cableLossDb, effectiveGainDbi(map, tx));
    if (cap < range.maxDbm) {
      range.maxDbm = cap;
      range.limitedBy = null;
      range.limitKind = 'eirp';
    }
  }
  return range;
}
