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
  /**
   * How far the visitor's wheel has asked the view toward its nearest stop, as a share above 0 (src/app/zoom.ts). Not
   * there at the farthest stop. While it is there the controls step back, so that nothing lies over the foot of the
   * globe, and a share that falls says the wheel turned out (src/ui/index.ts).
   */
  near?: number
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
  /**
   * Behind the pre-loader (src/loader): the sound's context is made and every file of every season is fetched and decoded
   * before a press, so that the first press does neither. Nothing sounds, and nothing is started: the context stands
   * until `unlock`. `onFile` is told of each file that is done.
   */
  warm?(onFile?: () => void): Promise<void>
  /**
   * The pre-loader waits no longer for what `warm` asked for (src/loader): it is cancelled. A request that is under way
   * is ended, a file that still comes is not decoded, and what a decoder still hands over is not kept. Nothing of the
   * sound is fetched or decoded after it, and whoever waits for a file of it has his answer at once, also where a
   * decoder never answers. From here on the page is one without sound, as one whose sound did not come (Order 688,
   * A2): `available` says no, `unlock` asks for nothing and sets nothing going, and `onWaived` is told once. An engine
   * that arrives after the loader gave its sound up is waived as it arrives, before it has asked for a file.
   */
  waive?(): void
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
  /** Told once when the sound is waived (`SoundEngine.waive`): the page then offers no control of a sound it has not. */
  onWaived?: () => void
}
