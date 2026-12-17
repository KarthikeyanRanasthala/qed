import { families, habits, type Family } from '@qed/engine'
import { favorite, zones } from './scorers'
export const instructions = `You are the Architect of Q.E.D., a mathematical bullet hell. Call prove exactly once with {source:string} and nothing else. Write original, compact, readable JavaScript scores. Aim for 10–18 lines and three interacting calls. First line // followed by a new poetic two-word title. No prose. No functions, loops, exports, arrays, property access or score wrapper. Only bare primitive calls with object literals, numeric constants, + - * / and wave(base, amplitude, integerDegrees, phase=0) for oscillating x,y,angle,gap. One complete replacement per repair.
The arena is 384×448, y down. 1200 ticks. The player starts at (194,386), moves 4 px/tick. Degrees clockwise from right. Space is tighter than it looks: shots have 7 extra px of proof inflation. Every part needs every (integer ticks), speed (px/tick), optional r (2–5), optional from and exclusive until. Use integer n except cross. Use defaults for color and spin. IMPORTANT: only x,y,angle,gap accept wave(). turn, phase and all other fields must be plain numbers. Exactly the example field names. Use ONLY primitives demonstrated below. No other calls. Break each long object literal across 3 lines. No extra properties. Give the hot quadrant intense sustained LOCAL pressure, leave a safe region on the opposite side with a moving escape. Avoid noise, use repetition, geometry and negative space. Aim 1700–2600 total shots, under 500 on screen. Score must hit a stationary player by tick 360. Include the given opening exactly. Alter main geometry, origin, cadence and turning, keep comparable density. No rapid turning ring (every must be >=18). Only one spiral. Never repeat recent primitive multisets. If a proof fails make a specific correction responding to its diagnostic.`
export function brief(family: Family, profile: number[], recent: string[], seed: number) {
  const q = favorite(profile),
    left = q % 2 === 0,
    upper = q < 2
  const central = [5, 6, 9, 10].reduce((s, i) => s + profile[i], 0) > 0.55
  const x = central ? (left ? 151 : 233) : left ? 98 : 286,
    y = central ? (upper ? 178 : 270) : upper ? 126 : 310,
    dir = left ? 1 : -1
  const choices = {
    rose: [
      `petal({x:${x},y:${y},n:42,lobes:7,depth:0.48,turn:13,every:26,speed:1.9,r:4.5})`,
      `ring({x:${x},y:${y},n:18,every:56,turn:-9,speed:1.55,r:4})`,
    ],
    curtain: [
      `curtain({edge:'${upper ? 'top' : 'bottom'}',n:32,gap:wave(${384 - x},72,39),width:152,every:26,speed:2.1,r:4.1})`,
      `cross({x:${x},y:${y},turn:13,every:6,speed:1.4,r:4.5})`,
    ],
    fan: [
      `fan({x:wave(${x},42,9),y:${upper ? 10 : 426},n:15,angle:wave(${upper ? 90 : 270},31,13),spread:92,every:10,speed:2.1,r:3.9})`,
      `ring({x:${x},y:${y},n:20,every:39,turn:13,speed:1.7,r:4})`,
    ],
    lattice: [
      `cross({x:${x - 42},y:${y},turn:7,every:6,speed:1.6,r:4.5})\ncross({x:${x + 42},y:${y},turn:-7,every:6,speed:1.6,r:4.5})`,
      `ring({x:${x},y:${y},n:24,turn:14,every:49,speed:1.7,r:4})`,
    ],
    orbital: [
      `orbit({x:${x},y:${y},n:11,radius:44,offset:115,turn:11,every:7,speed:1.5,r:4.5})`,
      `ring({x:${x},y:${y},n:24,every:48,turn:-11,speed:1.8,r:4})`,
    ],
    vortex: [
      `spiral({x:${x},y:${y},n:9,turn:${dir * 7},every:6,speed:1.52,r:3.9})`,
      `ring({x:${x},y:${y},n:28,every:44,turn:-9,speed:1.85,r:4})`,
    ],
  }
  const opening =
    family === 'curtain'
      ? 'cross({x:194,y:246,phase:90,every:90,until:1,speed:2})'
      : 'ring({x:194,y:246,n:8,phase:90,every:90,until:1,speed:2})'
  if (central && family === 'curtain') {
    choices.curtain = [
      `curtain({edge:'left',n:32,gap:wave(410,25,31),width:220,every:27,speed:2.45,r:3.9,life:134})`,
      `cross({x:174,y:198,turn:-9,every:4,speed:1.25,r:5,life:93})`,
    ]
  }
  const [a, b] = choices[family].map((line) =>
      central && family !== 'curtain'
        ? line
            .replaceAll('({', '({life:117,')
            .replace(/r:3\.\d/g, 'r:4')
            .replace(/,y:(10|426),/, ',y:' + (upper ? 92 : 356) + ',')
        : line,
    ),
    style = families[family]
  const pct = (v: number) => Math.round(v * 1000) / 10
  const signature = [a, b, opening]
    .join('\n')
    .split('\n')
    .map((line) => line.split('(')[0])
    .sort()
  while (recent.includes(signature.join('+'))) {
    signature.push(b.split('(')[0])
    signature.sort()
  }
  const cadence =
    family === 'curtain'
      ? 'Keep curtain.every 24–29 and the sustained cross.every 4–7, targeting the pressure zone. Only curtain uses edge, gap, width. No x or y for curtain. Keep edge, width, base gap exactly as given.'
      : (family === 'lattice' ? 'Each sustained cross fires every 5–7 ticks. ' : '') +
        'Keep all sustained parts within 10% of example n, every and speed. First sustained ring.every between 36 and 54.'
  const duplicates = signature.length - a.split('\n').length - 2
  const message = `1. Heatmap %: ${profile.slice(0, 16).map(pct).join(' ')}. Habits %: ${habits.map((h, i) => h + '=' + pct(profile[i + 16])).join(', ')}. ${central ? 'Central motion! Keep both emitters near the four middle cells and use life:100 to concentrate pressure.' : 'Sustain pressure around the favorite corner.'} Target ${zones[q]}, around (${x},${y}).\n2. Write a ${family}. ${style.style}. Only ${style.allowed.join(', ')}. Primary ${style.allowed[0]} must be 25–95% of individual shots.\n3. Two contrasting part examples (sustain the main pattern and a distinct accent):\n${a}\n${b}\n4. Avoid motifs: ${recent.join(', ') || 'none'}. Include this moving opening as an extra one-shot volley, preventing idle clears:\n${opening}\n5. Variation ${seed}: ${['braided', 'nested', 'tilting', 'off-axis', 'rippling', 'inverted', 'synchronous', 'staggered'][seed % 8]} rhythm. Exact required call multiset including opening: ${signature.join(', ')}. ${cadence} All sustained parts have r:4 to 4.8. ${duplicates ? 'An additional ' + b.split('(')[0] + ' part beyond these three examples should be sparse, from:300,until:720,every:64.' : ''} Keep x,y within 12px of example anchors, preserve life where given. Invent distinct turning angles, phases, wave motion and numeric values. Restrict wave() to x/y/gap/angle ONLY. Radius, offset, depth, turn, phase are constant numbers. Use the same legal fields as the examples. Put each long call on 3 lines. Write JS via prove now.`
  return { message, example: [a, b, opening].join('\n') }
}
