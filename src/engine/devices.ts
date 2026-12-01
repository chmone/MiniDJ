/**
 * The sound devices the engine page sees, by name. A device is chosen by its name, never by an id that can change, and the cable
 * is never an output. `outputMissing`: the chosen output is not listed. `outputFailed`: it is listed but stopped working, so the
 * Windows default plays until Windows reports a change in its devices (src/engine/output.ts). `inUse`: the name of the input the
 * engine listens to, if any. Names can carry a person's name: they go to the settings window only, never to the log or the
 * app's state (design 6.6).
 */
export interface EngineDevices { inputs: string[]; outputs: string[]; outputMissing: boolean; outputFailed: boolean; inUse: string | null }
/** The lists and the chosen output's state, before the engine adds the input it listens to. */
export type OutputLists = Omit<EngineDevices, 'inUse'>;
export type DeviceInfo = Pick<MediaDeviceInfo, 'kind' | 'label' | 'deviceId'>;

const SYSTEM_IDS = new Set(['default', 'communications']);

/** The virtual cable: a name with `VB-Audio Virtual Cable`, or one starting `CABLE In`. Voicemeeter's devices are not the cable. */
export function isCableOutput(label: string): boolean {
  return label.includes('VB-Audio Virtual Cable') || label.startsWith('CABLE In');
}

function namesOf(devices: readonly DeviceInfo[], kind: MediaDeviceKind): string[] {
  const seen = new Set<string>();
  for (const d of devices) {
    if (d.kind !== kind || SYSTEM_IDS.has(d.deviceId)) continue;
    const label = d.label.trim();
    if (label !== '') seen.add(label);
  }
  return [...seen];
}

/** The names of the inputs and the outputs, each once, in the order given; the outputs without the cable. */
export function deviceLists(devices: readonly DeviceInfo[]): { inputs: string[]; outputs: string[] } {
  return { inputs: namesOf(devices, 'audioinput'), outputs: namesOf(devices, 'audiooutput').filter((n) => !isCableOutput(n)) };
}

/** The `deviceId` to play on: the first listed output with exactly the chosen name; `''` (the Windows default) for none, an unlisted name and the cable. */
export function sinkFor(devices: readonly DeviceInfo[], chosen: string | null): string {
  if (chosen === null || isCableOutput(chosen)) return '';
  for (const d of devices) {
    if (d.kind === 'audiooutput' && !SYSTEM_IDS.has(d.deviceId) && d.label.trim() === chosen) return d.deviceId;
  }
  return '';
}

/** The lists, and the chosen output's state: missing while it is not listed; `failed` (it stopped working) counts only while it is listed. */
export function engineDevices(devices: readonly DeviceInfo[], chosen: string | null, failed = false): OutputLists {
  const lists = deviceLists(devices);
  const outputMissing = chosen !== null && !lists.outputs.includes(chosen);
  return { ...lists, outputMissing, outputFailed: chosen !== null && !outputMissing && failed };
}

const names = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length <= 64 && v.every((s) => typeof s === 'string' && s.length <= 200) ? [...(v as string[])] : null;

/** For the bus: a fresh copy of well-formed device lists, else null. */
export function parseEngineDevices(v: unknown): EngineDevices | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const inputs = names(o.inputs), outputs = names(o.outputs);
  const inUse = o.inUse === null ? null : typeof o.inUse === 'string' && o.inUse.length <= 200 ? o.inUse : undefined;
  if (inputs === null || outputs === null || typeof o.outputMissing !== 'boolean' || typeof o.outputFailed !== 'boolean' || inUse === undefined) return null;
  return { inputs, outputs, outputMissing: o.outputMissing, outputFailed: o.outputFailed, inUse };
}
