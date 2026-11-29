import { createServer } from 'vite'
import { rel } from './paths.mjs'

// Order 365, ruling A. A tool that only wants to ask the source a question (the cut's opening, the page's reader of a
// pack) loads the modules it needs through Vite with no config file. The page's own config (vite.config.ts) is for
// building and serving the page: its plugin writes public/assets/index.json when a build starts, so a check that loaded
// it wrote to the tree before it had said yes or no. Here nothing is built, nothing is served and nothing is written:
// the modules are read from src/ and handed to `use`, and the server is closed whatever `use` does.

/** The modules `files` of the source (paths from the root, as '/src/film/cut.ts'), handed to `use` in that order. */
export async function withSource(files, use) {
  const server = await createServer({ configFile: false, root: rel(), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const modules = []
    for (const file of files) modules.push(await server.ssrLoadModule(file))
    return await use(...modules)
  } finally {
    await server.close()
  }
}
