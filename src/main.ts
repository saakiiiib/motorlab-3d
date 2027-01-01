import './styles.css';
import {
  DEFAULT_INPUTS,
  DEFAULT_PRESET_ID,
  STALL_DEMO_INPUTS,
  ZERO_STATE,
  advanceFrame,
  computeOutputs,
  createClock,
  getSpeedPreset,
  interpolatedTheta,
  isAliased,
  resetTrip,
  type MotorInputs,
  type SpeedPresetId,
} from './physics';
import { createScene } from './scene/setup';
import { createCurrentPlot } from './plots/plots';
import { PLOT_SAMPLE_INTERVAL } from './plots/ringBuffer';
import { createControls } from './ui/controls';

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

let inputs: MotorInputs = { ...DEFAULT_INPUTS };
let presetId: SpeedPresetId = DEFAULT_PRESET_ID;
let clock = createClock({ ...ZERO_STATE });
let stallDemoActive = false;

let screenTime = 0;
let plotAccumulator = 0;
let lastTimestampMs: number | null = null;
let prevRenderedTheta = 0;
let skipNextAliasingCheck = true;

const ui = createControls({
  onSelectPreset(id) {
    presetId = id;
    if (id !== 'stall') {
      stallDemoActive = false;
    }
  },
  onToggleLock() {
    inputs = { ...inputs, lockedRotor: !inputs.lockedRotor };
    if (!inputs.lockedRotor) {
      stallDemoActive = false;
    }
  },
  onResetTrip() {
    clock = {
      ...clock,
      state: resetTrip(clock.state),
    };
  },
  onColdReset() {
    stallDemoActive = false;
    inputs = { ...DEFAULT_INPUTS };
    presetId = DEFAULT_PRESET_ID;
    clock = createClock({ ...ZERO_STATE });
    screenTime = 0;
    plotAccumulator = 0;
    prevRenderedTheta = 0;
    skipNextAliasingCheck = true;
    currentPlot.reset();
    currentPlot.pushSample(0, 0);
  },
  onStartStallDemo() {
    // Blueprint section 5: reset to cold motor, 24 V, duty 1, load 0, lock rotor, select Stall.
    // When it trips, switch to Real.
    stallDemoActive = true;
    inputs = { ...STALL_DEMO_INPUTS };
    presetId = 'stall';
    clock = createClock({ ...ZERO_STATE });
    screenTime = 0;
    plotAccumulator = 0;
    prevRenderedTheta = 0;
    skipNextAliasingCheck = true;
    currentPlot.reset();
    currentPlot.pushSample(0, 0);
  },
});

// Seed initial point at t = 0.
currentPlot.pushSample(0, clock.state.i);

sceneSetup.renderer.setAnimationLoop((nowMs: number) => {
  const frameTimeSec =
    lastTimestampMs === null ? 0 : Math.max((nowMs - lastTimestampMs) / 1000, 0);
  lastTimestampMs = nowMs;

  const wasTripped = clock.state.tripped;
  const timeScale = getSpeedPreset(presetId).timeScale;
  clock = advanceFrame(clock, inputs, frameTimeSec, timeScale);

  // Sample screen time first so trip marker aligns accurately on the plot x-axis.
  const dtScreen = frameTimeSec > 0 ? Math.min(frameTimeSec, 0.1) : 0;
  screenTime += dtScreen;

  // On trip transition: flash instrument alert, mark trip line on plot, and switch Stall demo to Real (1x).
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

  // Update 3D rotor from physics state (no faked visuals).
  sceneSetup.motor.update(renderTheta, clock.state.tWinding, inputs.lockedRotor);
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
  });
});
