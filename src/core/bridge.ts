export interface AppState {
  ready: boolean
  season: string
  target: string | null
  busy: boolean
  quality: string
  auto: boolean
  soundAvailable: boolean
  soundOn: boolean
  reducedMotion: boolean
  diagnostic: string
  state: string
  playing: 'live' | 'film-b' | 'film-a' | 'loop'
  /** The browser took the picture away and the page stands on a still (src/app/lost.ts): the controls stay, and do nothing. */
  lost?: boolean
}

export interface AppBridge {
  state(): AppState
  subscribe(fn: (s: AppState) => void): () => void
  shake(): void
  goTo(season: string): void
  setSound(on: boolean): void
  setQuality(level: string): void
  setSeason(season: string): void
  setState(state: string): void
  setDiagnostic(view: string): void
  play(what: AppState['playing']): void
  activity(): void
}

export interface InterfaceHandle {
  setVisible(visible: boolean): void
  /** Takes the interface from the page. With `keep` its status node stays, alone and empty, and is handed back. */
  dispose(keep?: boolean): HTMLElement | null
}

export interface ProbeLevelResult {
  level: string
  restMedianFps: number
  restSlowFps: number
  stormMedianFps: number
  stormSlowFps: number
}

export interface ProbeResult {
  levels: ProbeLevelResult[]
  graphics: string
  screen: string
  pixelRatio: number
  pick: string
  userAgent: string
  maths: string[]
  glass: string
}

export interface ProbeBridge {
  levels(): string[]
  secondsPerLevel(): number
  run(onProgress: (done: ProbeLevelResult[], running: { level: string; phase: 'rest' | 'storm'; fraction: number } | null) => void): Promise<ProbeResult>
}

export interface SoundEngine {
  available(): boolean
  unlock(): Promise<void>
  setMuted(muted: boolean): void
  setSeason(season: string, immediate?: boolean): void
  shake(to: string, barSeconds: number): void
  stir(strength: number): void
  tick(): void
  chime(): void
  bytesFetched(): number
  dispose(): void
}

export interface AudioIndexEntry {
  file: string
  start: number
  seconds: number
  gain: number
}

export interface AudioIndex {
  version: number
  bytes: number
  files: { file: string; bytes: number }[]
  sprites: Record<string, AudioIndexEntry>
  loops: Record<string, { file: string; loopStart: number; loopSeconds: number; gain: number }>
}

export interface SoundEngineOptions {
  index: AudioIndex | null
  baseUrl: string
  afterFirstPicture: Promise<void>
  seasons: string[]
}
