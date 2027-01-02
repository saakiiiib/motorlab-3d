import './styles.css';
import {
  DEFAULT_INPUTS,
  DEFAULT_PRESET_ID,
  STALL_DEMO_INPUTS,
  ZERO_STATE,
  advanceFrame,
  computeFieldArrows,
  computeOutputs,
  createClock,
  getSpeedPreset,
  interpolatedTheta,
  isAliased,
  resetTrip,
  type FeaBemfData,
  type MotorInputs,
  type SpeedPresetId,
} from './physics';
import { createScene, type CameraPresetId } from './scene/setup';
import type { AirgapFieldSnapshot } from './scene/fieldArrows';
import { createCurrentPlot } from './plots/plots';
import { PLOT_SAMPLE_INTERVAL } from './plots/ringBuffer';
import { createControls } from './ui/controls';
import { createExplainers } from './ui/explainers';

interface FeaJsonPayload {
  waveforms_180deg?: {
    theta_mech_deg: number[];
    bemf_norm: { scale_V_per_rads: number; A: number[]; B: number[]; C: number[] };
  };
  polar_field_grid?: {
    r_mm: number[];
    theta_deg: number[];
    snapshots?: { oc_deg_0?: { Br_T: number[][]; Btheta_T: number[][] } };
  };
}

const viewportEl = document.getElementById('viewport');
const plotEl = document.getElementById('current-plot');
if (!viewportEl || !plotEl) {
  throw new Error('Missing #viewport or #current-plot element');
}

const loadingEl = document.getElementById('viewport-loading');
const sceneSetup = createScene(viewportEl, (status) => {
  if (!loadingEl) return;
  if (status === 'loaded') {
    loadingEl.hidden = true;
    viewportEl.dataset.modelLoaded = 'glb';
  } else if (status === 'fallback') {
    loadingEl.hidden = true;
    viewportEl.dataset.modelLoaded = 'fallback';
  }
});
const currentPlot = createCurrentPlot(plotEl);
const explainers = createExplainers();

let inputs: MotorInputs = { ...DEFAULT_INPUTS };
let presetId: SpeedPresetId = DEFAULT_PRESET_ID;
let clock = createClock({ ...ZERO_STATE });
let stallDemoActive = false;
let cutawayEnabled = true;
let fieldsVisible = true;
let cameraPreset: CameraPresetId = 'iso';
let feaLoaded = false;

let screenTime = 0;
let plotAccumulator = 0;
let lastTimestampMs: number | null = null;
let prevRenderedTheta = 0;
let skipNextAliasingCheck = true;

// Load slotless FEA export (back-EMF shape + air-gap |B| snapshot) non-blockingly
fetch(`${import.meta.env.BASE_URL}data/fea.json`)
  .then((r) => (r.ok ? r.json() : null))
  .then((data: FeaJsonPayload | null) => {
    if (!data) return;
    const wf = data.waveforms_180deg;
    if (wf?.theta_mech_deg && wf.bemf_norm) {
      const bemf: FeaBemfData = {
        theta_mech_deg: wf.theta_mech_deg,
        scale_V_per_rads: wf.bemf_norm.scale_V_per_rads,
        A: wf.bemf_norm.A,
        B: wf.bemf_norm.B,
        C: wf.bemf_norm.C,
      };
      explainers.setFeaBemf(bemf);
    }
    const pg = data.polar_field_grid;
    const oc0 = pg?.snapshots?.oc_deg_0;
    if (pg && oc0) {
      const snap: AirgapFieldSnapshot = {
        r_mm: pg.r_mm,
        theta_deg: pg.theta_deg,
        Br_T: oc0.Br_T,
        Btheta_T: oc0.Btheta_T,
      };
      sceneSetup.motor.setAirgapData(snap);
    }
    feaLoaded = true;
  })
  .catch(() => {
    // Graceful fallback to ideal sinusoid if offline/unavailable
  });

const resetRun = (nextInputs: MotorInputs, nextPreset: SpeedPresetId, isStallDemo: boolean): void => {
  stallDemoActive = isStallDemo;
  inputs = { ...nextInputs };
  presetId = nextPreset;
  clock = createClock({ ...ZERO_STATE });
  screenTime = 0;
  plotAccumulator = 0;
  prevRenderedTheta = 0;
  skipNextAliasingCheck = true;
  currentPlot.reset();
  currentPlot.pushSample(0, 0);
};

const ui = createControls({
  onSelectPreset(id) {
    presetId = id;
    if (id !== 'stall') stallDemoActive = false;
  },
  onToggleLock() {
    inputs = { ...inputs, lockedRotor: !inputs.lockedRotor };
    if (!inputs.lockedRotor) stallDemoActive = false;
  },
  onToggleBrake() {
    stallDemoActive = false;
    inputs = { ...inputs, duty: inputs.duty > 0 ? 0 : 1 };
  },
  onResetTrip() {
    clock = { ...clock, state: resetTrip(clock.state) };
  },
  onColdReset() {
    resetRun(DEFAULT_INPUTS, DEFAULT_PRESET_ID, false);
  },
  onStartStartupDemo() {
    resetRun({ vSupply: 24, duty: 1, loadTorque: 0, lockedRotor: false }, DEFAULT_PRESET_ID, false);
  },
  onStartStallDemo() {
    resetRun(STALL_DEMO_INPUTS, 'stall', true);
  },
  onSetCutaway(enabled) {
    cutawayEnabled = enabled;
    sceneSetup.motor.setCutaway(enabled);
  },
  onToggleFields() {
    fieldsVisible = !fieldsVisible;
    sceneSetup.motor.setFieldsVisible(fieldsVisible);
  },
  onSelectCamera(preset) {
    cameraPreset = preset;
    sceneSetup.setCameraPreset(preset);
  },
});

currentPlot.pushSample(0, clock.state.i);

const debugObj = {
  theta: 0,
  omega: 0,
  i: 0,
  torque: 0,
  mmfAngle: null as number | null,
  arrowsVisible: false,
  duty: 1,
  feaLoaded: false,
};
(window as unknown as Record<string, unknown>).__motorlabDebug = debugObj;

sceneSetup.renderer.setAnimationLoop((nowMs: number) => {
  const frameTimeSec =
    lastTimestampMs === null ? 0 : Math.max((nowMs - lastTimestampMs) / 1000, 0);
  lastTimestampMs = nowMs;

  const wasTripped = clock.state.tripped;
  const timeScale = getSpeedPreset(presetId).timeScale;
  clock = advanceFrame(clock, inputs, frameTimeSec, timeScale);

  const dtScreen = frameTimeSec > 0 ? Math.min(frameTimeSec, 0.1) : 0;
  screenTime += dtScreen;

  if (!wasTripped && clock.state.tripped) {
    ui.triggerTripFlash();
    currentPlot.markTrip(screenTime);
    currentPlot.pushSample(screenTime, clock.state.i);
    plotAccumulator = 0;
    if (stallDemoActive) {
      presetId = 'real';
      stallDemoActive = false;
    }
  } else if (dtScreen > 0) {
    plotAccumulator += dtScreen;
    if (plotAccumulator >= PLOT_SAMPLE_INTERVAL) {
      plotAccumulator %= PLOT_SAMPLE_INTERVAL;
      currentPlot.pushSample(screenTime, clock.state.i);
    }
  }

  const renderTheta = interpolatedTheta(clock);
  const aliased = skipNextAliasingCheck
    ? false
    : isAliased(renderTheta - prevRenderedTheta);
  prevRenderedTheta = renderTheta;
  skipNextAliasingCheck = false;

  const outputs = computeOutputs(clock.state);
  const arrowSpec = computeFieldArrows(outputs.ia, outputs.ib, outputs.ic);

  sceneSetup.motor.update(
    renderTheta,
    outputs.coilCurrents,
    clock.state.tWinding,
    inputs.lockedRotor,
    outputs.torque,
  );
  sceneSetup.stepCamera(dtScreen);
  sceneSetup.controls.update();
  sceneSetup.renderer.render(sceneSetup.scene, sceneSetup.camera);

  ui.update({
    state: clock.state,
    outputs,
    inputs,
    presetId,
    simTime: clock.simTime,
    aliased,
    stallDemoActive,
    cutawayEnabled,
    fieldsVisible,
    cameraPreset,
  });

  explainers.update(clock.state, inputs, renderTheta);

  debugObj.theta = renderTheta;
  debugObj.omega = clock.state.omega;
  debugObj.i = clock.state.i;
  debugObj.torque = outputs.torque;
  debugObj.mmfAngle = arrowSpec ? arrowSpec.mmfAngle : null;
  debugObj.arrowsVisible = Boolean(arrowSpec) && fieldsVisible;
  debugObj.duty = inputs.duty;
  debugObj.feaLoaded = feaLoaded;
});
