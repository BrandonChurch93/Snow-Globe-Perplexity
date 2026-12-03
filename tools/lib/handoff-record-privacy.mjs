import os from 'node:os'
import * as L from './handoff.mjs'

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function redactRecordText(text, home = os.homedir()) {
  const base = home.replace(/[\\/]+$/, '')
  if (!base || /^[A-Za-z]:$/.test(base)) return text
  const win = /^[A-Za-z]:[\\/]|^\\\\/.test(base)
  const roots = [base, ...(win ? [base.replace(/\\/g, '/'), base.replace(/\//g, '\\')] : [])]
  const forms = [...new Set(roots.flatMap((p) => [p, JSON.stringify(p).slice(1, -1), encodeURI(p)]))].sort((a, b) => b.length - a.length)
  const before = /(^|[\s"'\x60=([:,>{;]|file:\/\/\/?)/.source
  const after = /(?=[\\/"'\x60\r\n\t ,):;\]}]|%2F|%5C|$)/.source
  return text.replace(new RegExp(before + '(?:' + forms.map(escapeRe).join('|') + ')' + after, win ? 'gi' : 'g'), '$1~')
}
