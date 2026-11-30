// Order 352, M4. The record of the carried files of film A's opening (audio/kept/typing/set.json) and its entry in the
// ledger (audio/RECORDS.json, `typing`) hold what this project says of those files and nothing else. For each file: its
// name, class, use and cue, its bytes and sha256, its format and length, the line of the other film's record, what the
// sound is and the text it was asked with. Of the source: the film, the repo, the commit, the folder, the record's
// lines, the tool and the day. Of the credits: that none was spent here, and the sentence that no call was made.
//
// This is the one list of those fields. The writer of the ledger's entry (npm run sound -- --typing) writes from it and
// refuses a record with a field outside it, and tests/typing-record.test.ts holds both tracked files to it.
export const TYPING_RECORD = {
  set: ['id', 'decision', 'ruling', 'state', 'what', 'source', 'credits', 'files', 'where', 'time'],
  source: ['film', 'repo', 'commit', 'folder', 'record', 'tool', 'made'],
  credits: ['spentInThisProject', 'note'],
  file: ['name', 'class', 'use', 'cue', 'bytes', 'sha256', 'sampleRate', 'channels', 'bits', 'samples', 'seconds', 'sourceLine', 'sound', 'prompt'],
  ledger: ['state', 'decision', 'record', 'files', 'laid', 'carried', 'bytes', 'creditsSpentInThisProject', 'source'],
  ledgerSource: ['repo', 'commit', 'folder'],
}

const outside = (o, list, at) => (o && typeof o === 'object' ? Object.keys(o).filter((k) => !list.includes(k)).map((k) => `${at}${k}`) : [])

/** The fields of a record of the carried files that are outside the list, each by its path. [] where there is none. */
export const outsideTypingSet = (set) => [
  ...outside(set, TYPING_RECORD.set, ''),
  ...outside(set?.source, TYPING_RECORD.source, 'source.'),
  ...outside(set?.credits, TYPING_RECORD.credits, 'credits.'),
  ...(set?.files ?? []).flatMap((f) => outside(f, TYPING_RECORD.file, `files[${f.name}].`)),
]

/** The same for the entry `typing` of the ledger. */
export const outsideTypingEntry = (entry) => [...outside(entry, TYPING_RECORD.ledger, ''), ...outside(entry?.source, TYPING_RECORD.ledgerSource, 'source.')]

// Decision 435: a file laid in more than one place names the places in its use, "laid: " and then the places (step-0:
// the level change and the build steps). It is laid all the same, and is counted so here and by the writer.
export const isLaid = (f) => f?.use === 'laid' || (typeof f?.use === 'string' && f.use.startsWith('laid: '))

/** The entry `typing` of the ledger: every field of the list, in the list's order, and no other. */
export function typingEntry(set, record) {
  const laid = set.files.filter(isLaid).length
  const has = {
    state: set.state,
    decision: set.decision,
    record,
    files: set.files.length,
    laid,
    carried: set.files.length - laid,
    bytes: set.files.reduce((n, f) => n + f.bytes, 0),
    creditsSpentInThisProject: 0,
    source: Object.fromEntries(TYPING_RECORD.ledgerSource.map((k) => [k, set.source[k]])),
  }
  return Object.fromEntries(TYPING_RECORD.ledger.map((k) => [k, has[k]]))
}
