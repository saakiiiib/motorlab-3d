import {
  SPEED_PRESETS,
  getSpeedPreset,
  type MotorInputs,
  type MotorOutputs,
  type MotorState,
  type SpeedPresetId,
} from '../physics';
import type { CameraPresetId } from '../scene/setup';

export interface ControlCallbacks {
  onSelectPreset: (preset: SpeedPresetId) => void;
  onToggleLock: () => void;
  onResetTrip: () => void;
  onColdReset: () => void;
  onStartStartupDemo: () => void;
  onStartStallDemo: () => void;
  onToggleBrake: () => void;
  onSetCutaway: (enabled: boolean) => void;
  onToggleFields: () => void;
  onSelectCamera: (preset: CameraPresetId) => void;
}

export interface UIHandle {
  triggerTripFlash: () => void;
  update: (view: {
    state: MotorState;
    outputs: MotorOutputs;
    inputs: MotorInputs;
    presetId: SpeedPresetId;
    simTime: number;
    aliased: boolean;
    stallDemoActive: boolean;
    cutawayEnabled: boolean;
    fieldsVisible: boolean;
    cameraPreset: CameraPresetId;
  }) => void;
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required UI element: #${id}`);
  }
  return el as T;
}

function formatSimTime(seconds: number): string {
  if (seconds < 0.1) {
    return `${(seconds * 1000).toFixed(1)} ms`;
  }
  if (seconds < 60) {
    return `${seconds.toFixed(3)} s`;
  }
  const mins = Math.floor(seconds / 60);
  const rem = seconds - mins * 60;
  return `${mins}m ${rem.toFixed(1)}s`;
}

export function createControls(callbacks: ControlCallbacks): UIHandle {
  const startupDemoBtn = getEl<HTMLButtonElement>('btn-startup-demo');
  const stallDemoBtn = getEl<HTMLButtonElement>('btn-stall-demo');
  const stallDemoLabel = getEl<HTMLElement>('btn-stall-demo-label');
  const lockBtn = getEl<HTMLButtonElement>('btn-lock');
  const brakeBtn = getEl<HTMLButtonElement>('btn-brake');
  const resetTripBtn = getEl<HTMLButtonElement>('btn-reset-trip');
  const coldResetBtn = getEl<HTMLButtonElement>('btn-cold-reset');
  const presetGroup = getEl<HTMLElement>('speed-presets');

  const cutawayBtn = getEl<HTMLButtonElement>('btn-cutaway');
  const fullHousingBtn = getEl<HTMLButtonElement>('btn-full-housing');
  const fieldsBtn = getEl<HTMLButtonElement>('btn-fields');
  const camButtons: Record<CameraPresetId, HTMLButtonElement> = {
    iso: getEl<HTMLButtonElement>('btn-cam-iso'),
    front: getEl<HTMLButtonElement>('btn-cam-front'),
    side: getEl<HTMLButtonElement>('btn-cam-side'),
  };

  const aliasingBanner = getEl<HTMLElement>('aliasing-banner');
  const telemetrySection = getEl<HTMLElement>('telemetry-section');
  const tripBadge = getEl<HTMLElement>('trip-badge');
  const twValue = getEl<HTMLElement>('val-tw');
  const thValue = getEl<HTMLElement>('val-th');
  const twBar = getEl<HTMLElement>('tw-bar-fill');
  const currentValue = getEl<HTMLElement>('val-current');
  const rpmValue = getEl<HTMLElement>('val-rpm');
  const presetValue = getEl<HTMLElement>('val-preset');
  const simTimeValue = getEl<HTMLElement>('val-sim-time');

  const presetButtons = new Map<SpeedPresetId, HTMLButtonElement>();
  presetGroup.innerHTML = '';
  for (const preset of SPEED_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn';
    btn.dataset.preset = preset.id;
    btn.title = preset.description;
    btn.innerHTML = `<span class="seg-name">${preset.label}</span><span class="seg-scale">${preset.shortLabel}</span>`;
    btn.addEventListener('click', () => callbacks.onSelectPreset(preset.id));
    presetGroup.appendChild(btn);
    presetButtons.set(preset.id, btn);
  }

  startupDemoBtn.addEventListener('click', () => callbacks.onStartStartupDemo());
  stallDemoBtn.addEventListener('click', () => callbacks.onStartStallDemo());
  lockBtn.addEventListener('click', () => callbacks.onToggleLock());
  brakeBtn.addEventListener('click', () => callbacks.onToggleBrake());
  resetTripBtn.addEventListener('click', () => callbacks.onResetTrip());
  coldResetBtn.addEventListener('click', () => callbacks.onColdReset());

  cutawayBtn.addEventListener('click', () => callbacks.onSetCutaway(true));
  fullHousingBtn.addEventListener('click', () => callbacks.onSetCutaway(false));
  fieldsBtn.addEventListener('click', () => callbacks.onToggleFields());
  for (const id of ['iso', 'front', 'side'] as const) {
    camButtons[id].addEventListener('click', () => callbacks.onSelectCamera(id));
  }

  let flashTimer: number | null = null;
  const triggerTripFlash = (): void => {
    telemetrySection.classList.remove('trip-flash');
    void telemetrySection.offsetWidth;
    telemetrySection.classList.add('trip-flash');
    if (flashTimer !== null) window.clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => {
      telemetrySection.classList.remove('trip-flash');
      flashTimer = null;
    }, 900);
  };

  const update: UIHandle['update'] = ({
    state,
    inputs,
    presetId,
    simTime,
    aliased,
    stallDemoActive,
    cutawayEnabled,
    fieldsVisible,
    cameraPreset,
  }) => {
    const preset = getSpeedPreset(presetId);

    for (const [id, btn] of presetButtons) {
      const active = id === presetId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    cutawayBtn.classList.toggle('active', cutawayEnabled);
    cutawayBtn.setAttribute('aria-pressed', String(cutawayEnabled));
    fullHousingBtn.classList.toggle('active', !cutawayEnabled);
    fullHousingBtn.setAttribute('aria-pressed', String(!cutawayEnabled));
    fieldsBtn.classList.toggle('active', fieldsVisible);
    fieldsBtn.setAttribute('aria-pressed', String(fieldsVisible));

    for (const id of ['iso', 'front', 'side'] as const) {
      const active = id === cameraPreset;
      camButtons[id].classList.toggle('active', active);
      camButtons[id].setAttribute('aria-pressed', String(active));
    }

    stallDemoBtn.classList.toggle('demo-running', stallDemoActive);
    stallDemoBtn.setAttribute('aria-pressed', String(stallDemoActive));
    stallDemoLabel.textContent = stallDemoActive ? 'Running stall…' : 'Stall demo';

    lockBtn.classList.toggle('active', inputs.lockedRotor);
    lockBtn.setAttribute('aria-pressed', String(inputs.lockedRotor));
    lockBtn.textContent = inputs.lockedRotor ? 'Unlock rotor' : 'Lock rotor';

    const braking = inputs.duty === 0;
    brakeBtn.classList.toggle('active', braking);
    brakeBtn.setAttribute('aria-pressed', String(braking));
    brakeBtn.textContent = braking ? 'Drive (24 V)' : 'Brake (0 V)';

    resetTripBtn.disabled = !state.tripped;
    resetTripBtn.classList.toggle('ready', state.tripped);

    aliasingBanner.hidden = !aliased;

    twValue.textContent = state.tWinding.toFixed(1);
    thValue.textContent = state.tHousing.toFixed(1);
    const pct = Math.min(Math.max(((state.tWinding - 25) / (155 - 25)) * 100, 0), 100);
    twBar.style.width = `${pct.toFixed(1)}%`;
    twBar.dataset.level =
      state.tripped || state.tWinding >= 135
        ? 'danger'
        : state.tWinding >= 75
          ? 'warn'
          : 'cool';

    if (state.tripped) {
      tripBadge.textContent = state.tWinding < 150 ? 'TRIPPED · COOLING' : 'TRIPPED · OPEN CIRCUIT';
      tripBadge.dataset.state = 'tripped';
    } else if (inputs.lockedRotor) {
      tripBadge.textContent = state.tWinding >= 125 ? 'LOCKED · CRITICAL' : 'LOCKED · HEATING';
      tripBadge.dataset.state = state.tWinding >= 125 ? 'danger' : 'warn';
    } else if (state.tWinding >= 85) {
      tripBadge.textContent = 'RUNNING · WARM';
      tripBadge.dataset.state = 'warn';
    } else if (Math.abs(state.omega) > 1 || Math.abs(state.i) > 0.2) {
      tripBadge.textContent = 'RUNNING';
      tripBadge.dataset.state = 'running';
    } else {
      tripBadge.textContent = 'IDLE';
      tripBadge.dataset.state = 'idle';
    }

    const rpm = (state.omega * 60) / (2 * Math.PI);
    currentValue.textContent = state.i.toFixed(1);
    rpmValue.textContent = Math.round(rpm).toLocaleString('en-US');
    presetValue.textContent = `${preset.label} · ${preset.shortLabel}`;
    simTimeValue.textContent = formatSimTime(simTime);
  };

  return { triggerTripFlash, update };
}
