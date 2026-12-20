import { families, habits, type Family } from '@qed/engine'
import { favorite, zones } from './scorers'
export const instructions = `You are the Architect of Q.E.D., a mathematical bullet hell. Call prove exactly once with {source:string}, nothing else. Write an original compact 10–20 line JavaScript score. First line // followed by a new poetic two-word English title (max 27 letters and spaces). No prose. No functions, loops, exports, arrays, property access or wrapper. Only bare primitive calls with object literals, numeric constants, + - * / and wave(base, amplitude, integerDegrees, phase=0) for oscillating x,y,angle,gap ONLY. One complete replacement per repair. Keep it to 3–4 calls, each split across three short lines.
Arena 384×448, y down. 1200 ticks. Spawn (194,386), speed 4 px/tick. Degrees clockwise from right. Allow 7 extra px for proof inflation. Each part needs every (integer ticks), speed (px/tick), integer n except cross. Optional from, exclusive until, life, r, color. Angle, phase and turn in degrees. No rapid turning ring (every >=18), at most one spiral. Only use the fields shown for your family. Give sustained parts BOTH colors, 'rose' and 'amber', prefer r:2.6–3.7 against bloom. Aim 2100–3000 shots, peak under 500. Use a dense local motif, slow (1.3–2.1) to keep bullets near their target. Aim for 1500–2100 primary shots over 1200 ticks, except curtains where gaps remove shots. Estimate by n*1200/every.
Hit the idle player by tick 360 with a traveling shot. NEVER emit at START, even on a single volley. The prover also rejects ANY surviving held direction or cardinal tap (12, 24, 36, 44 or 60 ticks) then idle, or a drag to center (192,224) then idle. Sweep all four corners, (3,386), (381,386), (194,3), (194,445) and the horizontal and vertical lines through spawn. Let players thread gaps, force them to keep moving. Sustain local pressure on hot tiles AND send long-lived shots through the opposite edge. Change the failing geometry on repair.`

// Field vocabularies rather than a presolved score. The model owns the
// origins, geometry, accents, timing, color balance and number of parts.
const pressure = {
  rose: 'Keep your flower centered in the hot quadrant, overlapping slow petals of different ages.',
  orbital:
    'Sweep around a compact focus in the hot quadrant with tight orbits. Use tangential shots, modest radius and frequent volleys.',
  vortex:
    'One spiral ONLY. Add a slow moving ring for broad reach; every turning ring needs every >= 18. Use rain if a third primitive is needed.',
  fan: 'Shoot inward from the nearest edge of the hot quadrant, sweeping across it. A second fan can intersect the first.',
  lattice:
    'Interlock several crosses inside the hot quadrant. Four rays per cross, so use fast cadences.',
  curtain:
    'Align the thick side of each curtain with the hot quadrant. Keep a dense spinning cross there while the gap travels on the cooler side.',
}
const grammar = {
  ring: 'ring({x,y,n,phase:0,turn:11,every,speed}) — radial; integer turn coprime to 360/n sweeps new angles',
  petal: 'petal({x,y,n,lobes,depth:0.48,phase:0,turn:13,every,speed}) — n >= 3*lobes, depth 0.05–0.85',
  curtain:
    "curtain({edge:'top',gap:wave(192,100,47),width:130,n:36,every:48,speed:2}) — edge top/bottom/left/right, gap is its center, no x/y",
  cross: 'cross({x,y,phase:0,turn:9,every,speed}) — four rays, no n',
  fan: 'fan({x,y,n,angle,spread,every,speed}) — center angle plus full spread',
  orbit:
    'orbit({x,y,n,radius:40,offset:105,turn:11,every,speed}) — radius, offset, turn are numbers ONLY. Offset from outward, nonzero turn',
  spiral:
    'spiral({x,y,n:9,phase:0,turn:7,every:6,speed}) — EXACTLY ONE spiral in the entire score, nonzero numeric turn. Never add a second.',
  rain: 'rain({x,y,n,width,angle,every,speed}) — broad parallel fall',
}
// Offer all unused 3–4 part combinations only when this family can actually
// collide with recent history. The composer still owns every numeric choice.
export function arrangements(family: Family, recent: string[]) {
  const [primary, a, b] = families[family].allowed
  const unused: string[] = []
  let collision = false
  for (const size of [3, 4]) {
    for (let n = 1; n < size && (primary !== 'spiral' || n === 1); n++) {
      for (let m = 0; m <= size - n; m++) {
        const parts = [...Array(n).fill(primary), ...Array(m).fill(a), ...Array(size - n - m).fill(b)]
        if (recent.includes([...parts].sort().join('+'))) collision = true
        else unused.push(parts.join('+'))
      }
    }
  }
  return collision ? unused : []
}
function isCenterWeaver(profile: number[]) {
  return [5, 6, 9, 10].reduce((s, i) => s + profile[i], 0) > 0.55
}

export function targetingHint(profile: number[], lift: number | null) {
  if (lift !== null && lift >= 0.95 && lift < 1 && isCenterWeaver(profile))
    return 'Keep origins and aim centered. Lengthen short-lived local shots or fire more often by reducing every. Keep any timing values specified in the brief. Preserve long-lived edge coverage.'
  return 'Move local emitters INSIDE the hottest tiles. Aim across neighboring hot tiles. Preserve long-lived edge coverage.'
}

// Short-lived shots from a wall spend most of their flight in cold tiles.
function centerPressure(family: Family, q: number) {
  const tile = `(${q % 2 ? 240 : 144},${q < 2 ? 168 : 280})`
  const focus = `Center weaver. Concentrate trajectories in the middle four tiles, especially the one centered at ${tile}. `
  if (family === 'fan')
    return (
      focus +
      `Set life:110 on every fan. Launch broad swaying fans from INSIDE the board near its center (192,224), sweeping toward ${zones[q]} (about ${[225, 315, 135, 45][q]} degrees). Start supporting rain inside too. No wall emitters.`
    )
  if (family === 'curtain')
    return (
      focus +
      'Use a single sustained curtain for edge coverage. Fire a rotating cross with every:12 plus oblique rain inside the middle tiles. Count only shots outside the gap toward the curtain share.'
    )
  return focus + pressure[family]
}

export function brief(
  family: Family,
  profile: number[],
  recent: string[],
  seed: number,
  titles: string[] = [],
) {
  const q = favorite(profile),
    central = isCenterWeaver(profile)
  const pct = (v: number) => Math.round(v * 1000) / 10
  const style = families[family]
  const movement = [
    'braided',
    'nested',
    'tilting',
    'off-axis',
    'rippling',
    'inverted',
    'syncopated',
    'staggered',
  ][seed % 8]
  const aim = central ? centerPressure(family, q) : pressure[family]
  const coverage =
    family === 'curtain'
      ? 'Slide a wide opening side to side across the full playfield. Dense n:36 lines reach corners. Let one solid section cross the idle player early. Keep the curtain alive across the board.'
      : 'A full-lifetime turning ring near mid-board can cover edges AND hit idle. Send a downward spoke from x:194 well above the player (phase:0, n divisible by four, e.g. n:24 turn:11 every:46). Vary rhythm and rotation, avoid fixed spokes.'
  const available = arrangements(family, recent)
  // Resolve the discrete collision here. Keep the actual geometry, timing and
  // color decisions in the model, including on repairs.
  const preferred = available.filter((s) => {
    const parts = s.split('+')
    if (family === 'curtain')
      return parts.includes('cross') && parts.filter((p) => p === 'curtain').length === 1
    return parts.includes('ring') && (family !== 'lattice' || parts[1] === 'cross')
  })
  const choices = preferred.length ? preferred : available
  const required = choices[seed % choices.length]
  const constraint = required
    ? 'Required call list in order: ' +
      required +
      '. Exactly ' +
      required.split('+').length +
      ' calls, including duplicates. No substitutions.'
    : ''
  const message = `${constraint}
Heatmap % row-major: ${profile.slice(0, 16).map(pct).join(' ')}. Habits %: ${habits.map((h, i) => h + '=' + pct(profile[16 + i])).join(', ')}.
Target ${zones[q]}. ${aim} ${central ? 'Give local motifs roughly 100–150 ticks of life. Keep the separate edge sweep long-lived.' : 'Design a strong repeated motif in the hottest quadrant; keep an exit toward cooler tiles.'}
Compose a ${movement} ${family}. ${style.style}. Choose at least two distinct primitives; ${style.allowed[0]} must account for 25–95% of individual shots. Legal signatures (supply values):
${style.allowed.map((k) => grammar[k]).join('\n')}
${coverage}
Use sustained calls. No extra one-shot. Design your own rhythm, anchors, oscillations and interplay. Break long calls across lines. CRITICAL: phase, radius, offset, turn, speed, spread, depth, life and width are CONSTANT NUMBERS. Never wave() there. ONLY x, y, angle and gap can oscillate.
${available.length ? 'Already used, forbidden: ' + recent.join(', ') + '.' : 'Avoid these sorted primitive multisets: ' + (recent.join(', ') || 'none') + '.'}
${style.allowed.some((name) => name === 'cross') ? 'Never include n inside cross(). Its four rays are automatic.' : ''}
Banned titles (including plurals): ${titles.join(', ') || 'none'}. Invent a title from imagery beyond colors or primitive names. ${constraint} Submit via prove now.`
  return { message, required, available }
}
