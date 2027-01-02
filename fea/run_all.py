"""
Runs all 5 calibrated 2D nonlinear magnetostatic FEA studies for the Maxon EC-4pole 30 (#305013):
  1. Open-circuit rotor sweep (0..180 deg mech, 2 deg steps) -> flux linkage, back-EMF, THD, cogging
  2. Loaded torque vs angle at I_ref = 10 A (0..180 deg mech, 2 deg steps) -> K, torque ripple
  3. Starting / stall torque vs angle at I_stall = 235.294 A (0..60 deg mech, 2 deg steps)
  4. Torque vs current saturation sweep (0 -> 235.294 A, averaged over full 30 deg period)
  5. Full 2D field exports (open-circuit at 0, 15, 30, 45 deg + 10 A at 0 deg + 235.3 A at 0 deg)
     + downsampled polar B-field grid and compact /workspace/motorlab-fea/export/fea.json.
"""
import os
import json
import math
import time
import numpy as np
from scipy.interpolate import LinearNDInterpolator

from motor_params import GEOM, PM, DATASHEET, phase_currents
from solver import run_batch

WORK_DIR = "/workspace/motorlab-fea/work"
FIELDS_DIR = os.path.join(WORK_DIR, "fields")
EXPORT_PATH = "/workspace/motorlab-fea/export/fea.json"
RAW_CACHE = os.path.join(WORK_DIR, "fea_raw.json")


def spectral_derivative_periodic(y: np.ndarray, period_rad: float) -> np.ndarray:
    """Exact periodic FFT derivative dy/dtheta on uniform grid [0, period) (excluding endpoint)."""
    N = len(y)
    Y = np.fft.rfft(y)
    k = np.fft.rfftfreq(N, d=period_rad / (2.0 * math.pi * N))
    dY = 1j * k * Y
    if N % 2 == 0:
        dY[-1] = 0.0
    return np.fft.irfft(dY, n=N)


def compute_harmonics_and_thd(wave: np.ndarray):
    """
    Compute Fourier harmonic magnitudes of one full electrical period waveform (excluding endpoint).
    Returns dict with fundamental amplitude, THD %, and harmonics 1..15.
    """
    N = len(wave)
    fft_vals = np.fft.rfft(wave)
    amps = 2.0 * np.abs(fft_vals) / N
    amps[0] /= 2.0
    h1 = float(amps[1])
    harmonics = {int(h): float(amps[h]) for h in range(1, min(16, len(amps)))}
    thd = math.sqrt(sum(amps[h] ** 2 for h in range(2, min(25, len(amps))))) / h1 * 100.0
    return {"fundamental": h1, "thd_pct": thd, "harmonics": harmonics}


def parse_msh_nodes_and_field(prefix: str):
    """Load Gmsh v2 nodes (x, y) and GetDP NodeTable B=(Bx, By, 0) and Az."""
    nodes = {}
    with open(f"{prefix}.msh") as f:
        in_nodes = False
        for line in f:
            s = line.strip()
            if s == "$Nodes":
                in_nodes = True
                next(f)
                continue
            if s == "$EndNodes":
                break
            if in_nodes:
                p = s.split()
                nodes[int(p[0])] = (float(p[1]), float(p[2]))

    def read_nodetable(path, ncols):
        xs, ys, vals = [], [], []
        with open(path) as f:
            next(f)  # count
            for line in f:
                p = line.strip().split()
                if len(p) < 1 + ncols:
                    continue
                nid = int(p[0])
                if nid in nodes:
                    x, y = nodes[nid]
                    xs.append(x); ys.append(y)
                    if ncols == 1:
                        vals.append(float(p[1]))
                    else:
                        vals.append([float(p[i]) for i in range(1, 1 + ncols)])
        return np.array(xs), np.array(ys), np.array(vals)

    xb, yb, bvec = read_nodetable(f"{prefix}_b.txt", 3)
    xa, ya, az = read_nodetable(f"{prefix}_az.txt", 1)
    return xb, yb, bvec[:, 0], bvec[:, 1], xa, ya, az


def sample_polar_grid(prefix: str, r_mm_vals, n_theta: int = 72):
    """Interpolate (Br, Btheta) onto a compact polar grid (r_mm, theta_deg) for WebGL/arrows."""
    xb, yb, bx, by, _, _, _ = parse_msh_nodes_and_field(prefix)
    pts = np.column_stack([xb, yb])
    interp_bx = LinearNDInterpolator(pts, bx, fill_value=0.0)
    interp_by = LinearNDInterpolator(pts, by, fill_value=0.0)

    thetas_deg = np.linspace(0.0, 360.0, n_theta, endpoint=False)
    thetas_rad = np.deg2rad(thetas_deg)
    br_grid = []
    bt_grid = []
    for r_mm in r_mm_vals:
        r = r_mm * 1e-3
        qx = r * np.cos(thetas_rad)
        qy = r * np.sin(thetas_rad)
        bxi = interp_bx(qx, qy)
        byi = interp_by(qx, qy)
        br = bxi * np.cos(thetas_rad) + byi * np.sin(thetas_rad)
        bt = -bxi * np.sin(thetas_rad) + byi * np.cos(thetas_rad)
        br_grid.append([round(float(v), 4) for v in br])
        bt_grid.append([round(float(v), 4) for v in bt])
    return br_grid, bt_grid


def main():
    os.makedirs(FIELDS_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(EXPORT_PATH), exist_ok=True)
    t_start = time.time()

    # 1. Open-circuit sweep: 0..180 deg in 2 deg steps (91 points = 1 electrical period)
    angles_180 = [float(a) for a in range(0, 182, 2)]
    oc_field_angles = {0.0, 30.0}
    print(f"[1/4] Running open-circuit sweep ({len(angles_180)} angles, 0..180 deg, 2 deg step)...")
    t0 = time.time()
    oc_tasks = [{
        "theta_deg": th,
        "i_amp": 0.0,
        "geom": GEOM,
        "export_fields": (th in oc_field_angles),
        "field_save_dir": FIELDS_DIR,
        "tag": f"oc_th{int(th):03d}",
    } for th in angles_180]
    oc_res = run_batch(oc_tasks, max_workers=8)
    print(f"      Done in {time.time() - t0:.1f} s")

    # 2. Loaded torque sweep at I_ref = 10 A: 0..180 deg in 2 deg steps (91 points)
    I_ref = 10.0
    print(f"[2/4] Running loaded sweep at I_ref={I_ref} A ({len(angles_180)} angles)...")
    t0 = time.time()
    load_tasks = [{
        "theta_deg": th,
        "i_amp": I_ref,
        "geom": GEOM,
        "export_fields": (th == 0.0),
        "field_save_dir": FIELDS_DIR,
        "tag": f"i10_th{int(th):03d}",
    } for th in angles_180]
    load_res = run_batch(load_tasks, max_workers=8)
    print(f"      Done in {time.time() - t0:.1f} s")

    # 3. Stall torque vs angle at I_stall = 235.294 A: 0..60 deg in 2 deg steps (31 points = 2 full ripple periods)
    I_stall = DATASHEET["stall_current"]
    angles_60 = [float(a) for a in range(0, 62, 2)]
    print(f"[3/4] Running stall sweep at I_stall={I_stall:.2f} A ({len(angles_60)} angles, 0..60 deg)...")
    t0 = time.time()
    stall_tasks = [{
        "theta_deg": th,
        "i_amp": I_stall,
        "geom": GEOM,
        "export_fields": (th == 0.0),
        "field_save_dir": FIELDS_DIR,
        "tag": f"istall_th{int(th):03d}",
    } for th in angles_60]
    stall_res = run_batch(stall_tasks, max_workers=8)
    print(f"      Done in {time.time() - t0:.1f} s")

    # Extra canonical open-circuit field snapshots at 15 deg and 45 deg (exact half-slot / pole midpoint)
    print("[3b/4] Exporting canonical field snapshots at 15 deg and 45 deg...")
    run_batch([
        {"theta_deg": 15.0, "i_amp": 0.0, "geom": GEOM, "export_fields": True, "field_save_dir": FIELDS_DIR, "tag": "oc_th015"},
        {"theta_deg": 45.0, "i_amp": 0.0, "geom": GEOM, "export_fields": True, "field_save_dir": FIELDS_DIR, "tag": "oc_th045"},
    ], max_workers=2)

    # 4. Current sweep 0 -> I_stall (averaged over 6 angles [0,5,10,15,20,25] deg = 1 full 30 deg period)
    curr_levels = [0.0, 2.0, 5.0, 7.61, 10.0, 20.0, 35.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 220.0, I_stall]
    avg_angles = [0.0, 5.0, 10.0, 15.0, 20.0, 25.0]
    sat_tasks = []
    for i_val in curr_levels:
        if i_val in (0.0, I_ref, I_stall):
            continue
        for th in avg_angles:
            sat_tasks.append({"theta_deg": th, "i_amp": i_val, "geom": GEOM})
    print(f"[4/4] Running saturation current sweep ({len(sat_tasks)} solves across {len(curr_levels)} currents)...")
    t0 = time.time()
    sat_raw = run_batch(sat_tasks, max_workers=8)
    print(f"      Done in {time.time() - t0:.1f} s")

    # --- Post-process Open-Circuit: Back-EMF, THD, Cogging ---
    theta_deg = np.array([r["theta_deg"] for r in oc_res])
    lam_a = np.array([r["lam_a"] for r in oc_res])
    lam_b = np.array([r["lam_b"] for r in oc_res])
    lam_c = np.array([r["lam_c"] for r in oc_res])
    t_cog = np.array([r["torque"] for r in oc_res])

    # Spectral derivative on [0, pi) (90 points, 1 electrical period = pi rad mech)
    dlam_a = spectral_derivative_periodic(lam_a[:-1], math.pi)
    dlam_b = spectral_derivative_periodic(lam_b[:-1], math.pi)
    dlam_c = spectral_derivative_periodic(lam_c[:-1], math.pi)
    # Append endpoint (periodic)
    dlam_a = np.append(dlam_a, dlam_a[0])
    dlam_b = np.append(dlam_b, dlam_b[0])
    dlam_c = np.append(dlam_c, dlam_c[0])

    rpm_ref = 10000.0
    omega_ref = rpm_ref * 2.0 * math.pi / 60.0
    ea_ref = omega_ref * dlam_a
    eb_ref = omega_ref * dlam_b
    ec_ref = omega_ref * dlam_c
    eab_ref = ea_ref - eb_ref

    harm_ph = compute_harmonics_and_thd(dlam_a[:-1])
    harm_ll = compute_harmonics_and_thd((dlam_a - dlam_b)[:-1])
    ke_ph_fund = harm_ph["fundamental"]
    ke_ll_fund = harm_ll["fundamental"]
    ke_ll_peak = float(np.max(np.abs(dlam_a - dlam_b)))
    ke_ll_rms = float(np.sqrt(np.mean((dlam_a[:-1] - dlam_b[:-1]) ** 2)))

    # --- Post-process Loaded 10 A ---
    t_10 = np.array([r["torque"] for r in load_res])
    t_10_avg = float(np.mean(t_10[:-1]))
    t_10_pp = float(np.ptp(t_10[:-1]))
    t_10_ripple_pct = t_10_pp / t_10_avg * 100.0
    K_10 = t_10_avg / I_ref
    K_err_pct = (K_10 / DATASHEET["K"] - 1.0) * 100.0

    # Cross-check torque from dlambda/dtheta * i_k
    ia_arr = np.array([r["ia"] for r in load_res])
    ib_arr = np.array([r["ib"] for r in load_res])
    ic_arr = np.array([r["ic"] for r in load_res])
    t_10_bemf = dlam_a * ia_arr + dlam_b * ib_arr + dlam_c * ic_arr
    t_10_bemf_avg = float(np.mean(t_10_bemf[:-1]))

    # Estimate phase-to-phase inductance L_ll from theta=0 (i_b=+10, i_c=-10)
    lam_b_oc0 = oc_res[0]["lam_b"]
    lam_c_oc0 = oc_res[0]["lam_c"]
    lam_b_10 = load_res[0]["lam_b"]
    lam_c_10 = load_res[0]["lam_c"]
    L_ll_fea = ((lam_b_10 - lam_c_10) - (lam_b_oc0 - lam_c_oc0)) / I_ref

    # --- Post-process Stall Torque ---
    t_stall = np.array([r["torque"] for r in stall_res])
    # First 15 points = 0..28 deg = 1 full 30 deg period; check periodicity against 30..58 deg
    t_stall_p1 = t_stall[:15]
    t_stall_p2 = t_stall[15:30]
    stall_period_diff = float(np.max(np.abs(t_stall_p1 - t_stall_p2)))
    t_stall_avg = float(np.mean(t_stall[:-1]))
    t_stall_min = float(np.min(t_stall[:-1]))
    t_stall_max = float(np.max(t_stall[:-1]))
    t_stall_pp = float(np.ptp(t_stall[:-1]))
    K_stall = t_stall_avg / I_stall

    # --- Post-process Saturation Curve T(i) ---
    by_curr = {}
    for r in sat_raw:
        by_curr.setdefault(round(r["i_amp"], 4), []).append(r["torque"])
    sat_curve = []
    for i_val in curr_levels:
        if i_val == 0.0:
            t_avg = float(np.mean(t_cog[:-1]))
            t_min, t_max = float(np.min(t_cog[:-1])), float(np.max(t_cog[:-1]))
        elif i_val == I_ref:
            t_avg = t_10_avg
            t_min, t_max = float(np.min(t_10[:-1])), float(np.max(t_10[:-1]))
        elif i_val == I_stall:
            t_avg = t_stall_avg
            t_min, t_max = t_stall_min, t_stall_max
        else:
            vals = by_curr[round(i_val, 4)]
            t_avg = float(np.mean(vals))
            t_min, t_max = float(np.min(vals)), float(np.max(vals))
        k_eff = (t_avg / i_val) if i_val > 0 else ke_ll_fund
        sat_curve.append({
            "current_A": round(float(i_val), 3),
            "torque_avg_Nm": round(t_avg, 5),
            "torque_min_Nm": round(t_min, 5),
            "torque_max_Nm": round(t_max, 5),
            "K_eff_Nm_per_A": round(float(k_eff), 6),
        })

    # --- Sample Polar Grid B-field for WebGL / Arrows ---
    # 12 radii covering rotor yoke (3.5, 5.0), magnets (6.5, 7.5), airgap (8.25),
    # tooth tips & body (8.8, 9.8, 11.0, 12.2), stator yoke (13.2, 14.0), and outer housing (14.8)
    r_grid_mm = [3.5, 5.0, 6.5, 7.5, 8.25, 8.8, 9.8, 11.0, 12.2, 13.2, 14.0, 14.8]
    n_theta_grid = 72  # 5 deg steps
    polar_fields = {}
    for th in [0, 15, 30, 45]:
        br_g, bt_g = sample_polar_grid(os.path.join(FIELDS_DIR, f"oc_th{th:03d}"), r_grid_mm, n_theta_grid)
        polar_fields[f"oc_deg_{th}"] = {"theta_deg": th, "current_A": 0.0, "Br_T": br_g, "Btheta_T": bt_g}
    for tag, th, curr in [("i10_th000", 0, 10.0), ("istall_th000", 0, round(I_stall, 2))]:
        br_g, bt_g = sample_polar_grid(os.path.join(FIELDS_DIR, tag), r_grid_mm, n_theta_grid)
        polar_fields[tag] = {"theta_deg": th, "current_A": curr, "Br_T": br_g, "Btheta_T": bt_g}

    # --- Build Compact Web Export (/workspace/motorlab-fea/export/fea.json) ---
    # Normalize back-EMF shape to unit fundamental peak of d(lambda_A)/dtheta (in V/(rad/s) per phase, also raw normalized)
    norm_scale = ke_ph_fund
    fea_export = {
        "schema_version": "1.0",
        "model": "slotless",
        "motor": DATASHEET["name"],
        "solver": "Gmsh 4.13.1 + GetDP 3.5.0 (2D nonlinear magnetostatic FEA, M270-35A B-H)",
        "geometry_mm": {
            "R_shaft": round(GEOM["R_sh"] * 1e3, 3),
            "R_rotor_yoke": round(GEOM["R_ry"] * 1e3, 3),
            "R_magnet": round(GEOM["R_m"] * 1e3, 3),
            "R_winding_in": round(GEOM["R_wi"] * 1e3, 3),
            "R_winding_out": round(GEOM["R_wo"] * 1e3, 3),
            "R_stator_yoke_in": round(GEOM["R_wo"] * 1e3, 3),
            "R_stator_od": round(GEOM["R_so"] * 1e3, 3),
            "R_housing_od": round(GEOM["R_housing"] * 1e3, 3),
            "pole_arc_deg": GEOM["pole_arc_deg"],
            "L_stack": round(GEOM["L_stack"] * 1e3, 3),
            "N_turns_per_coil": GEOM["N_c"],
            "magnet_Br_T": PM["Br"],
            "magnet_mur": PM["mur"],
        },
        "calibration": {
            "K_target_Nm_per_A": DATASHEET["K"],
            "K_fea_10A_Nm_per_A": round(K_10, 6),
            "K_error_pct": round(K_err_pct, 3),
            "Ke_ll_fundamental_V_per_rads": round(ke_ll_fund, 6),
            "Ke_ll_peak_V_per_rads": round(ke_ll_peak, 6),
            "Ke_ph_fundamental_V_per_rads": round(ke_ph_fund, 6),
            "T_10A_bemf_crosscheck_Nm": round(t_10_bemf_avg, 5),
            "L_ll_fea_uH": round(L_ll_fea * 1e6, 2),
            "L_ll_datasheet_uH": round(DATASHEET["L_ll"] * 1e6, 2),
        },
        "summary": {
            "bemf_phase_thd_pct": round(harm_ph["thd_pct"], 2),
            "bemf_ll_thd_pct": round(harm_ll["thd_pct"], 2),
            "cogging_pp_mNm": round(float(np.ptp(t_cog[:-1])) * 1e3, 3),
            "torque_10A_avg_mNm": round(t_10_avg * 1e3, 3),
            "torque_10A_ripple_pp_mNm": round(t_10_pp * 1e3, 3),
            "torque_10A_ripple_pct": round(t_10_ripple_pct, 2),
            "stall_current_A": round(I_stall, 3),
            "stall_torque_avg_Nm": round(t_stall_avg, 4),
            "stall_torque_min_Nm": round(t_stall_min, 4),
            "stall_torque_max_Nm": round(t_stall_max, 4),
            "K_stall_Nm_per_A": round(K_stall, 6),
            "K_saturation_drop_pct": round((1.0 - K_stall / K_10) * 100.0, 2),
        },
        "waveforms_180deg": {
            "theta_mech_deg": [round(float(a), 1) for a in theta_deg],
            "flux_linkage_mWb": {
                "A": [round(float(v * 1e3), 4) for v in lam_a],
                "B": [round(float(v * 1e3), 4) for v in lam_b],
                "C": [round(float(v * 1e3), 4) for v in lam_c],
            },
            "bemf_norm": {
                "scale_V_per_rads": round(norm_scale, 6),
                "A": [round(float(v / norm_scale), 5) for v in dlam_a],
                "B": [round(float(v / norm_scale), 5) for v in dlam_b],
                "C": [round(float(v / norm_scale), 5) for v in dlam_c],
            },
            "cogging_Nm": [round(float(v), 5) for v in t_cog],
            "torque_10A_Nm": [round(float(v), 5) for v in t_10],
        },
        "stall_waveforms_60deg": {
            "current_A": round(I_stall, 3),
            "theta_mech_deg": [round(float(r["theta_deg"]), 1) for r in stall_res],
            "torque_Nm": [round(float(v), 5) for v in t_stall],
        },
        "torque_vs_current": sat_curve,
        "polar_field_grid": {
            "r_mm": r_grid_mm,
            "theta_deg": [round(float(a), 1) for a in np.linspace(0.0, 360.0, n_theta_grid, endpoint=False)],
            "snapshots": polar_fields,
        },
    }

    with open(EXPORT_PATH, "w") as f:
        json.dump(fea_export, f, separators=(",", ":"))
    size_kb = os.path.getsize(EXPORT_PATH) / 1024.0

    # Save full raw data for plotting scripts
    with open(RAW_CACHE, "w") as f:
        json.dump({
            "fea_export": fea_export,
            "harm_ph": harm_ph,
            "harm_ll": harm_ll,
            "rpm_ref": rpm_ref,
            "ea_ref": ea_ref.tolist(),
            "eb_ref": eb_ref.tolist(),
            "ec_ref": ec_ref.tolist(),
            "eab_ref": eab_ref.tolist(),
            "t_10_bemf": t_10_bemf.tolist(),
            "stall_period_diff": stall_period_diff,
        }, f)

    print("\n================ FEA SUMMARY ================")
    print(f"Total runtime: {time.time() - t_start:.1f} s")
    print(f"Export size:   {size_kb:.1f} KB ({EXPORT_PATH})")
    print(f"Calibration:   K_target = {DATASHEET['K']:.5f} N*m/A")
    print(f"               K_fea (10 A, Arkkio) = {K_10:.5f} N*m/A ({K_err_pct:+.2f}%)")
    print(f"               K_fea (10 A, dlam*i) = {t_10_bemf_avg/I_ref:.5f} N*m/A")
    print(f"               Ke_LL (fund) = {ke_ll_fund:.5f} V/(rad/s), Ke_LL (peak) = {ke_ll_peak:.5f} V/(rad/s)")
    print(f"Back-EMF THD:  Phase = {harm_ph['thd_pct']:.2f}%, Line-to-Line = {harm_ll['thd_pct']:.2f}%")
    print(f"               Phase harmonics (rel to H1): H3={harm_ph['harmonics'][3]/harm_ph['fundamental']*100:.1f}%, H5={harm_ph['harmonics'][5]/harm_ph['fundamental']*100:.1f}%, H7={harm_ph['harmonics'][7]/harm_ph['fundamental']*100:.1f}%")
    print(f"Cogging:       p-p = {float(np.ptp(t_cog[:-1]))*1e3:.2f} mN*m (mean = {float(np.mean(t_cog[:-1]))*1e3:+.3f} mN*m)")
    print(f"Torque @ 10A:  avg = {t_10_avg*1e3:.2f} mN*m, p-p = {t_10_pp*1e3:.2f} mN*m ({t_10_ripple_pct:.1f}%)")
    print(f"Stall @ 235A:  avg = {t_stall_avg:.3f} N*m (min {t_stall_min:.3f}, max {t_stall_max:.3f}), K_stall = {K_stall:.5f} N*m/A ({(1 - K_stall/K_10)*100:.1f}% drop)")
    print(f"               30-deg periodicity check max diff = {stall_period_diff:.5f} N*m")
    print(f"Inductance:    L_ll (FEA) = {L_ll_fea*1e6:.1f} uH vs datasheet {DATASHEET['L_ll']*1e6:.1f} uH")


if __name__ == "__main__":
    main()
