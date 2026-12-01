/** The sound devices the engine page sees, by name. A device is chosen by its name, never by an id that can change, and the cable is never an output. */
export interface EngineDevices { inputs: string[]; outputs: string[]; outputMissing: boolean }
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

export function engineDevices(devices: readonly DeviceInfo[], chosen: string | null): EngineDevices {
  const lists = deviceLists(devices);
  return { ...lists, outputMissing: chosen !== null && !lists.outputs.includes(chosen) };
}

const names = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length <= 64 && v.every((s) => typeof s === 'string' && s.length <= 200) ? [...(v as string[])] : null;

/** For the bus: a fresh copy of well-formed device lists, else null. */
export function parseEngineDevices(v: unknown): EngineDevices | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const inputs = names(o.inputs), outputs = names(o.outputs);
  if (inputs === null || outputs === null || typeof o.outputMissing !== 'boolean') return null;
  return { inputs, outputs, outputMissing: o.outputMissing };
}
