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
import { createScene, type CameraPresetId } from './scene/setup';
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
let cutawayEnabled = true;
let cameraPreset: CameraPresetId = 'iso';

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
  onSetCutaway(enabled) {
    cutawayEnabled = enabled;
    sceneSetup.motor.setCutaway(enabled);
  },
  onSelectCamera(preset) {
    cameraPreset = preset;
    sceneSetup.setCameraPreset(preset);
  },
});

currentPlot.pushSample(0, clock.state.i);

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

  // Update 3D rotor, 6 coils (signed ia/ib/ic + Tw glow), and lock clamp from physics state.
  sceneSetup.motor.update(
    renderTheta,
    outputs.coilCurrents,
    clock.state.tWinding,
    inputs.lockedRotor,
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
    cameraPreset,
  });
});
