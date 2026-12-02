#!/usr/bin/env node
// node tools/relay-doctor.mjs --folder <the render folder>
// The first doctor of the render PC. It needs no package and no commit of the render, and it changes nothing.
import { runDoctor } from './lib/relay-doctor.mjs'

const { code, text } = await runDoctor(process.argv.slice(2))
process.stdout.write(text)
process.exitCode = code
