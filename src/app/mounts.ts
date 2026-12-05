import type { AppBridge, AudioIndex, InterfaceHandle, ProbeBridge, SoundEngine, SoundEngineOptions } from '../core/bridge'

interface InterfaceModule {
  mountInterface(root: HTMLElement, bridge: AppBridge): InterfaceHandle
}
interface ProbeModule {
  mountProbe(root: HTMLElement, bridge: ProbeBridge): void
}
interface AudioModule {
  createSoundEngine(opts: SoundEngineOptions): SoundEngine
}

const interfaces = import.meta.glob<InterfaceModule>('../ui/index.ts')
const probes = import.meta.glob<ProbeModule>('../probe/index.ts')
const audios = import.meta.glob<AudioModule>('../audio/index.ts')

/** The scripts that the page has asked for and has not been given yet, each as how it ends: whole, or not at all. */
const owed = new Set<Promise<boolean>>()

const first = <T>(found: Record<string, () => Promise<T>>, part = true): Promise<T | null> => {
  const load = Object.values(found)[0]
  if (!load) return Promise.resolve(null)
  const asked = load()
  if (part) {
    const came: Promise<boolean> = asked.then(
      () => true,
      () => false,
    )
    owed.add(came)
    void came.then(() => owed.delete(came))
  }
  return asked.catch(() => null)
}

export const loadInterface = (): Promise<InterfaceModule | null> => first(interfaces)
export const loadProbe = (): Promise<ProbeModule | null> => first(probes)
// A page without its sound is whole (src/loader/index.ts): its script is no part that the page waits for.
export const loadAudio = (): Promise<AudioModule | null> => first(audios, false)
/**
 * The scripts of the page that are asked for and not given yet, as one promise (Order 693, M9): true when every one of
 * them has come whole, false when one did not come. Never settled by a clock. None where no script is in the air.
 */
export const scriptsOwed = (): Promise<boolean> | null => (owed.size === 0 ? null : Promise.all([...owed]).then((all) => all.every(Boolean)))
export const audioIndex: AudioIndex | null = __AUDIO_INDEX__
export const audioShips = audioIndex !== null && Object.keys(audios).length > 0
export const audioBase = (): string => new URL('audio/', document.baseURI).href
