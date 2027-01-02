import {
  computeOperatingPoint,
  computeVoltageBudget,
  sampleFeaPhaseBemf,
  type FeaBemfData,
  type MotorInputs,
  type MotorState,
} from '../physics';

export interface ExplainersUI {
  setFeaBemf: (data: FeaBemfData) => void;
  update: (state: MotorState, inputs: MotorInputs, renderThetaRad: number) => void;
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

/**
 * Renders the three Phase 5 live explainers:
 * 1. Torque-speed line with moving operating-point dot (start-up explainer)
 * 2. Voltage budget bar: V = i·R + K·ω (+ L·di/dt)
 * 3. Per-phase back-EMF trace using the slotless FEA waveform shape
 */
export function createExplainers(): ExplainersUI {
  // 1. Torque-speed canvas
  const tsCanvas = getEl<HTMLCanvasElement>('ts-curve-canvas');
  const tsCtx = tsCanvas.getContext('2d');
  const tsReadout = getEl<HTMLElement>('ts-readout');

  // 2. Voltage budget bar elements
  const vbResBar = getEl<HTMLElement>('vb-seg-res');
  const vbEmfBar = getEl<HTMLElement>('vb-seg-emf');
  const vbIndBar = getEl<HTMLElement>('vb-seg-ind');
  const vbText = getEl<HTMLElement>('vb-readout');

  // 3. Per-phase back-EMF canvas
  const emfCanvas = getEl<HTMLCanvasElement>('bemf-trace-canvas');
  const emfCtx = emfCanvas.getContext('2d');
  const emfReadout = getEl<HTMLElement>('bemf-readout');

  let feaBemf: FeaBemfData | null = null;

  const drawTorqueSpeed = (state: MotorState, inputs: MotorInputs): void => {
    const pt = computeOperatingPoint(state, inputs);
    tsReadout.textContent = `${pt.torqueNm.toFixed(2)} N·m @ ${Math.round(pt.rpm).toLocaleString()} rpm`;
    if (!tsCtx) return;

    const w = tsCanvas.width;
    const h = tsCanvas.height;
    const padL = 34;
    const padR = 12;
    const padT = 12;
    const padB = 22;
    const pw = w - padL - padR;
    const ph = h - padT - padB;

    tsCtx.clearRect(0, 0, w, h);

    // Subtle grid + axes
    tsCtx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    tsCtx.lineWidth = 1;
    tsCtx.beginPath();
    tsCtx.moveTo(padL, padT);
    tsCtx.lineTo(padL, padT + ph);
    tsCtx.lineTo(padL + pw, padT + ph);
    tsCtx.stroke();

    // Linear torque-speed line from (0, stallTorque) to (noLoadRpm, 0)
    const x0 = padL;
    const y0 = padT + ph * 0.12; // stall torque top
    const x1 = padL + pw * 0.94;
    const y1 = padT + ph;        // zero torque baseline

    tsCtx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    tsCtx.lineWidth = 2;
    tsCtx.beginPath();
    tsCtx.moveTo(x0, y0);
    tsCtx.lineTo(x1, y1);
    tsCtx.stroke();

    // Axis labels
    tsCtx.fillStyle = '#8b949e';
    tsCtx.font = '10px system-ui, sans-serif';
    tsCtx.textAlign = 'right';
    tsCtx.fillText(`${pt.stallTorqueNm.toFixed(2)}`, padL - 4, y0 + 3);
    tsCtx.fillText('0', padL - 4, y1 + 3);
    tsCtx.textAlign = 'center';
    tsCtx.fillText('0', x0, h - 6);
    tsCtx.textAlign = 'right';
    tsCtx.fillText(`${(pt.noLoadRpm / 1000).toFixed(1)}k rpm`, x1, h - 6);

    // Moving operating-point dot
    const dotX = x0 + Math.max(0, Math.min(1.06, pt.xNorm)) * (x1 - x0);
    const dotY = y1 - Math.max(-0.22, Math.min(1.08, pt.yNorm)) * (y1 - y0);

    tsCtx.beginPath();
    tsCtx.arc(dotX, dotY, 7, 0, Math.PI * 2);
    tsCtx.fillStyle = pt.torqueNm < -0.01 ? 'rgba(251, 113, 133, 0.28)' : 'rgba(245, 158, 11, 0.28)';
    tsCtx.fill();

    tsCtx.beginPath();
    tsCtx.arc(dotX, dotY, 4, 0, Math.PI * 2);
    tsCtx.fillStyle = pt.torqueNm < -0.01 ? '#fb7185' : '#f59e0b';
    tsCtx.fill();
    tsCtx.strokeStyle = '#ffffff';
    tsCtx.lineWidth = 1.2;
    tsCtx.stroke();
  };

  const drawVoltageBudget = (state: MotorState, inputs: MotorInputs): void => {
    const vb = computeVoltageBudget(state, inputs);
    const vScale = Math.max(Math.abs(vb.vEff), Math.abs(vb.vBackEmf), Math.abs(vb.vRes), 1);

    if (vb.openCircuit) {
      vbResBar.style.width = '0%';
      vbEmfBar.style.width = `${Math.min(100, (Math.abs(vb.vBackEmf) / vScale) * 100).toFixed(1)}%`;
      vbIndBar.style.width = '0%';
      vbText.textContent = `OPEN CIRCUIT (tripped) · K·ω = ${vb.vBackEmf.toFixed(1)} V`;
      return;
    }

    const totalAbs = Math.max(Math.abs(vb.vRes) + Math.abs(vb.vBackEmf) + Math.abs(vb.vInd), 0.1);
    const pctRes = (Math.abs(vb.vRes) / totalAbs) * 100;
    const pctEmf = (Math.abs(vb.vBackEmf) / totalAbs) * 100;
    const pctInd = Math.abs(vb.vInd) > 0.05 ? (Math.abs(vb.vInd) / totalAbs) * 100 : 0;

    vbResBar.style.width = `${pctRes.toFixed(1)}%`;
    vbEmfBar.style.width = `${pctEmf.toFixed(1)}%`;
    vbIndBar.style.width = `${pctInd.toFixed(1)}%`;

    const indPart = Math.abs(vb.vInd) > 0.15 ? ` + L·di/dt ${vb.vInd.toFixed(1)} V` : '';
    vbText.textContent = `V=${vb.vEff.toFixed(1)} V  |  i·R ${vb.vRes.toFixed(1)} V + K·ω ${vb.vBackEmf.toFixed(1)} V${indPart}`;
  };

  const drawBemfTrace = (state: MotorState, inputs: MotorInputs, thetaRad: number): void => {
    const omega = inputs.lockedRotor ? 0 : state.omega;
    const [ea, eb, ec] = sampleFeaPhaseBemf(feaBemf, thetaRad, omega);
    const vPeak = Math.max(Math.abs(omega * 0.0105), 1.0);
    emfReadout.textContent = `eA ${ea.toFixed(1)} · eB ${eb.toFixed(1)} · eC ${ec.toFixed(1)} V`;
    if (!emfCtx) return;

    const w = emfCanvas.width;
    const h = emfCanvas.height;
    const padL = 28;
    const padR = 8;
    const padT = 8;
    const padB = 16;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const midY = padT + ph / 2;

    emfCtx.clearRect(0, 0, w, h);

    // Zero line
    emfCtx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    emfCtx.lineWidth = 1;
    emfCtx.beginPath();
    emfCtx.moveTo(padL, midY);
    emfCtx.lineTo(padL + pw, midY);
    emfCtx.stroke();

    // Draw 3-phase FEA waveforms over 0..180 deg mech (1 electrical period)
    const colors = ['#38bdf8', '#f59e0b', '#34d399'];
    const nPts = 60;
    for (let ch = 0; ch < 3; ch++) {
      emfCtx.strokeStyle = colors[ch];
      emfCtx.lineWidth = 1.5;
      emfCtx.beginPath();
      for (let k = 0; k <= nPts; k++) {
        const th = (k / nPts) * Math.PI;
        const vals = sampleFeaPhaseBemf(feaBemf, th, omega);
        const x = padL + (k / nPts) * pw;
        const y = midY - (vals[ch] / vPeak) * (ph * 0.44);
        if (k === 0) emfCtx.moveTo(x, y);
        else emfCtx.lineTo(x, y);
      }
      emfCtx.stroke();
    }

    // Current rotor angle cursor (mod 180° mech)
    let deg = ((thetaRad * 180) / Math.PI) % 180;
    if (deg < 0) deg += 180;
    const curX = padL + (deg / 180) * pw;
    emfCtx.strokeStyle = 'rgba(248, 250, 252, 0.78)';
    emfCtx.lineWidth = 1.2;
    emfCtx.setLineDash([3, 2]);
    emfCtx.beginPath();
    emfCtx.moveTo(curX, padT);
    emfCtx.lineTo(curX, padT + ph);
    emfCtx.stroke();
    emfCtx.setLineDash([]);

    // Labels
    emfCtx.fillStyle = '#8b949e';
    emfCtx.font = '9.5px system-ui, sans-serif';
    emfCtx.textAlign = 'right';
    emfCtx.fillText(`+${vPeak.toFixed(0)}V`, padL - 3, padT + 8);
    emfCtx.fillText(`-${vPeak.toFixed(0)}V`, padL - 3, padT + ph);
    emfCtx.textAlign = 'left';
    emfCtx.fillText('0°', padL, h - 3);
    emfCtx.textAlign = 'right';
    emfCtx.fillText('180° (1 elec. period)', padL + pw, h - 3);
  };

  return {
    setFeaBemf(data) {
      feaBemf = data;
    },
    update(state, inputs, renderThetaRad) {
      drawTorqueSpeed(state, inputs);
      drawVoltageBudget(state, inputs);
      drawBemfTrace(state, inputs, renderThetaRad);
    },
  };
}
