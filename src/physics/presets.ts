import type { MotorInputs } from './types';

export type SpeedPresetId = 'slowmo' | 'stall' | 'real' | 'fast';

export interface SpeedPreset {
  id: SpeedPresetId;
  label: string;
  shortLabel: string;
  timeScale: number;
  description: string;
}

/** Speed presets from blueprint section 5. */
export const SPEED_PRESETS: readonly SpeedPreset[] = [
  {
    id: 'slowmo',
    label: 'Slow-mo',
    shortLabel: '1/500×',
    timeScale: 1 / 500,
    description: 'Spin-up and rotation (~0.56 rev/s at no load)',
  },
  {
    id: 'stall',
    label: 'Stall',
    shortLabel: '1/10×',
    timeScale: 1 / 10,
    description: 'Locked rotor trips in ~3 s real time',
  },
  {
    id: 'real',
    label: 'Real',
    shortLabel: '1×',
    timeScale: 1,
    description: 'Real time; post-trip winding cools below 60 °C in ~3 s',
  },
  {
    id: 'fast',
    label: 'Fast',
    shortLabel: '50×',
    timeScale: 50,
    description: 'Fast forward for long thermal transients',
  },
] as const;

export const DEFAULT_PRESET_ID: SpeedPresetId = 'slowmo';

export function getSpeedPreset(id: SpeedPresetId): SpeedPreset {
  const found = SPEED_PRESETS.find((p) => p.id === id);
  if (!found) {
    throw new Error(`Unknown speed preset: ${id}`);
  }
  return found;
}

/** Default running inputs at 24 V no-load, unlocked. */
export const DEFAULT_INPUTS: MotorInputs = {
  vSupply: 24,
  duty: 1,
  loadTorque: 0,
  lockedRotor: false,
};

/** Stall demo inputs from blueprint section 5: 24 V, duty 1, load 0, locked. */
export const STALL_DEMO_INPUTS: MotorInputs = {
  vSupply: 24,
  duty: 1,
  loadTorque: 0,
  lockedRotor: true,
};

/** Blueprint section 5 aliasing threshold: 30 degrees per rendered frame. */
export const ALIASING_THRESHOLD_RAD = Math.PI / 6;

export function isAliased(deltaThetaRad: number): boolean {
  return Math.abs(deltaThetaRad) > ALIASING_THRESHOLD_RAD;
}
