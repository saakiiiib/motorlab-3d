import {
  SPEED_PRESETS,
  getSpeedPreset,
  type MotorInputs,
  type MotorOutputs,
  type MotorState,
  type SpeedPresetId,
} from '../physics';

export interface ControlCallbacks {
  onSelectPreset: (preset: SpeedPresetId) => void;
  onToggleLock: () => void;
  onResetTrip: () => void;
  onColdReset: () => void;
  onStartStallDemo: () => void;
}

export interface UIHandle {
  update: (view: {
    state: MotorState;
    outputs: MotorOutputs;
    inputs: MotorInputs;
    presetId: SpeedPresetId;
    simTime: number;
    aliased: boolean;
    stallDemoActive: boolean;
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
  const stallDemoBtn = getEl<HTMLButtonElement>('btn-stall-demo');
  const lockBtn = getEl<HTMLButtonElement>('btn-lock');
  const resetTripBtn = getEl<HTMLButtonElement>('btn-reset-trip');
  const coldResetBtn = getEl<HTMLButtonElement>('btn-cold-reset');
  const presetGroup = getEl<HTMLElement>('speed-presets');

  const aliasingBanner = getEl<HTMLElement>('aliasing-banner');
  const tripBadge = getEl<HTMLElement>('trip-badge');
  const twValue = getEl<HTMLElement>('val-tw');
  const thValue = getEl<HTMLElement>('val-th');
  const twBar = getEl<HTMLElement>('tw-bar-fill');
  const currentValue = getEl<HTMLElement>('val-current');
  const rpmValue = getEl<HTMLElement>('val-rpm');
  const presetValue = getEl<HTMLElement>('val-preset');
  const simTimeValue = getEl<HTMLElement>('val-sim-time');

  // Build speed preset buttons from blueprint section 5 table.
  const presetButtons = new Map<SpeedPresetId, HTMLButtonElement>();
  presetGroup.innerHTML = '';
  for (const preset of SPEED_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dataset.preset = preset.id;
    btn.title = preset.description;
    btn.innerHTML = `<span class="preset-name">${preset.label}</span><span class="preset-scale">${preset.shortLabel}</span>`;
    btn.addEventListener('click', () => callbacks.onSelectPreset(preset.id));
    presetGroup.appendChild(btn);
    presetButtons.set(preset.id, btn);
  }

  stallDemoBtn.addEventListener('click', () => callbacks.onStartStallDemo());
  lockBtn.addEventListener('click', () => callbacks.onToggleLock());
  resetTripBtn.addEventListener('click', () => callbacks.onResetTrip());
  coldResetBtn.addEventListener('click', () => callbacks.onColdReset());

  const update: UIHandle['update'] = ({
    state,
    inputs,
    presetId,
    simTime,
    aliased,
    stallDemoActive,
  }) => {
    const preset = getSpeedPreset(presetId);

    for (const [id, btn] of presetButtons) {
      const active = id === presetId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    stallDemoBtn.classList.toggle('demo-active', stallDemoActive);

    lockBtn.classList.toggle('active', inputs.lockedRotor);
    lockBtn.setAttribute('aria-pressed', String(inputs.lockedRotor));
    lockBtn.textContent = inputs.lockedRotor ? 'Unlock rotor' : 'Lock rotor';

    resetTripBtn.disabled = !state.tripped;
    resetTripBtn.classList.toggle('needs-reset', state.tripped);

    aliasingBanner.hidden = !aliased;

    // Temperature readouts & thermal bar (25 °C -> 155 °C).
    twValue.textContent = `${state.tWinding.toFixed(1)} °C`;
    thValue.textContent = `${state.tHousing.toFixed(1)} °C`;
    const pct = Math.min(Math.max(((state.tWinding - 25) / (155 - 25)) * 100, 0), 100);
    twBar.style.width = `${pct.toFixed(1)}%`;
    twBar.dataset.level =
      state.tripped || state.tWinding >= 145
        ? 'danger'
        : state.tWinding >= 95
          ? 'warn'
          : 'ok';

    if (state.tripped) {
      tripBadge.textContent = 'TRIPPED (≥155 °C · open circuit)';
      tripBadge.dataset.state = 'tripped';
    } else if (state.tWinding >= 120) {
      tripBadge.textContent = 'HOT — approaching 155 °C trip';
      tripBadge.dataset.state = 'warn';
    } else {
      tripBadge.textContent = 'OK';
      tripBadge.dataset.state = 'ok';
    }

    const rpm = (state.omega * 60) / (2 * Math.PI);
    currentValue.textContent = `${state.i.toFixed(1)} A`;
    rpmValue.textContent = `${Math.round(rpm).toLocaleString('en-US')} rpm`;
    presetValue.textContent = `${preset.label} (${preset.shortLabel})`;
    simTimeValue.textContent = formatSimTime(simTime);
  };

  return { update };
}
