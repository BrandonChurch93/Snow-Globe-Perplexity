export const clock = (s) => {
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`
}

export const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n')

/** The part "Takes and cuts" of cut/CUES.md. The column and the sentence of a take that goes on over its join are written only into a list that has such a take. */
export function takesSection(c) {
  if (!c.takes.some((t) => t.kind === 'take' || t.kind === 'globes') && !c.cuts.length) return []
  const at = (frame) => clock(frame / c.fps)
  const on = c.takes.flatMap((t, i) => (t.goesOnOverJoin ? [`\`${t.id}\` into \`${c.takes[i + 1].id}\``] : []))
  const mark = (cell) => (on.length ? [cell] : [])
  const out = ['## Takes and cuts', '']
  out.push('A take is a run of frames with a camera of its own. Where the camera of one take does not go on into the next, the picture jumps from one frame to the next: a hard cut on a beat line.')
  out.push('')
  out.push(
    table(
      ['Take', 'Shot', 'Kind', 'Starts', 'Bar and beat', 'Beats', 'Frames', 'Cut onto', ...mark('Goes on over the join'), 'Camera', 'Shows'],
      c.takes.map((t) => [`\`${t.id}\``, `\`${t.shot}\``, t.kind, at(t.first), `${t.bar + 1}.${t.beat + 1}`, String(t.beats), `${t.first} to ${t.last}`, t.cut ? 'yes' : '', ...mark(t.goesOnOverJoin ? 'yes' : ''), t.cameras ? (t.ease ? `moves${t.cameras.via ? ' through a middle camera' : ''}, ${t.ease}` : 'stands still') : t.kind === 'shake' ? 'locked' : 'as the film moves it', t.shows ?? '']),
    ),
  )
  out.push('')
  out.push(c.cuts.length ? `${c.cuts.length} hard ${c.cuts.length === 1 ? 'cut' : 'cuts'}, each on a beat line: ${c.cuts.map((x) => `frame ${x.frame} (${at(x.frame)}, bar ${x.bar + 1} beat ${x.beat + 1}) from \`${x.from}\` to \`${x.to}\``).join('; ')}.` : on.length ? 'No hard cut.' : 'No hard cut: every take begins on the camera the take before ends on.')
  out.push('')
  if (on.length) {
    out.push(`${on.length === 1 ? '1 take goes' : `${on.length} takes go`} on over a join: ${on.join(', ')}. Such a take does not end on its last camera: its way is laid over one frame more than the take has, so on its own last frame it is one step short, and it arrives on the first frame of the take after it, which is drawn with the camera that take gives. Every other take that is given cameras is on its last camera on its own last frame, also where no cut follows it.`)
    out.push('')
  }
  return out
}

export const takeHead = (t, first, how, next) => `${t.id}: frames ${t.first} to ${t.last}, from bar ${t.bar} beat ${t.beat}, ${t.beats} beats, ${t.cut ? 'a hard cut onto its first frame' : first ? 'the first take' : 'joined to the take before it, no cut'}, ${how}${t.goesOnOverJoin ? `, goes on over the join into ${next.id}` : ''}`

export const lastFrameWords = (t) => `last frame, ${t.last}${t.goesOnOverJoin ? ', one step short of its last camera' : ''}`
