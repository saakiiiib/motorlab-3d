"""
Generates 5 publication-quality, dark-themed FEA plots in /workspace/motorlab-shots/fea-*.png.
"""
import os
import json
import math
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.tri as mtri
from matplotlib.patches import Circle

WORK_DIR = "/workspace/motorlab-fea/work"
FIELDS_DIR = os.path.join(WORK_DIR, "fields")
SHOTS_DIR = "/workspace/motorlab-shots"
os.makedirs(SHOTS_DIR, exist_ok=True)

# Dark theme matching MotorLab 3D UI
BG = "#0d1117"
PANEL = "#161b22"
GRID = "#30363d"
TEXT = "#e6edf3"
MUTED = "#8b949e"
CYAN = "#38bdf8"
AMBER = "#f59e0b"
ROSE = "#fb7185"
EMERALD = "#34d399"
VIOLET = "#a78bfa"

plt.rcParams.update({
    "figure.facecolor": BG,
    "axes.facecolor": PANEL,
    "axes.edgecolor": GRID,
    "axes.labelcolor": TEXT,
    "xtick.color": MUTED,
    "ytick.color": MUTED,
    "text.color": TEXT,
    "grid.color": GRID,
    "grid.alpha": 0.45,
    "font.size": 10,
    "axes.titlesize": 11.5,
    "axes.titleweight": "bold",
    "legend.facecolor": "#0d1117",
    "legend.edgecolor": GRID,
})

with open(os.path.join(WORK_DIR, "fea_raw.json")) as f:
    raw = json.load(f)
fea = raw["fea_export"]


def load_mesh_and_field(prefix: str):
    """Load Gmsh v2 nodes, triangles (excluding outer air beyond R_housing), |B|, and Az."""
    node_id_to_idx = {}
    xs, ys = [], []
    tris = []
    tri_phys = []

    with open(f"{prefix}.msh") as f:
        mode = None
        for line in f:
            s = line.strip()
            if s == "$Nodes":
                mode = "nodes"; next(f); continue
            if s == "$EndNodes":
                mode = None; continue
            if s == "$Elements":
                mode = "elems"; next(f); continue
            if s == "$EndElements":
                mode = None; continue
            if mode == "nodes":
                p = s.split()
                nid = int(p[0])
                node_id_to_idx[nid] = len(xs)
                xs.append(float(p[1]) * 1e3)
                ys.append(float(p[2]) * 1e3)
            elif mode == "elems":
                p = s.split()
                etype = int(p[1])
                if etype == 2:  # triangle
                    ntags = int(p[2])
                    phys = int(p[3])
                    n1, n2, n3 = int(p[3 + ntags]), int(p[4 + ntags]), int(p[5 + ntags])
                    tris.append([node_id_to_idx[n1], node_id_to_idx[n2], node_id_to_idx[n3]])
                    tri_phys.append(phys)

    xs = np.array(xs)
    ys = np.array(ys)
    tris = np.array(tris)
    tri_phys = np.array(tri_phys)

    bnorm = np.zeros(len(xs))
    az = np.zeros(len(xs))
    with open(f"{prefix}_b.txt") as f:
        next(f)
        for line in f:
            p = line.strip().split()
            if len(p) >= 4:
                idx = node_id_to_idx.get(int(p[0]))
                if idx is not None:
                    bx, by = float(p[1]), float(p[2])
                    bnorm[idx] = math.hypot(bx, by)
    with open(f"{prefix}_az.txt") as f:
        next(f)
        for line in f:
            p = line.strip().split()
            if len(p) >= 2:
                idx = node_id_to_idx.get(int(p[0]))
                if idx is not None:
                    az[idx] = float(p[1])

    # Mask out outer air outside housing (phys == 110 with centroid > 15.0 mm)
    cx = xs[tris].mean(axis=1)
    cy = ys[tris].mean(axis=1)
    cr = np.hypot(cx, cy)
    keep = cr <= 15.15
    return xs, ys, tris[keep], bnorm, az


def plot_flux_maps():
    panels = [
        ("oc_th000", "Open-Circuit  θ = 0°  (I = 0 A)"),
        ("oc_th015", "Open-Circuit  θ = 15°  (I = 0 A)"),
        ("oc_th030", "Open-Circuit  θ = 30°  (I = 0 A)"),
        ("istall_th000", "Stall Saturation  θ = 0°  (I = 235.3 A)"),
    ]
    fig, axes = plt.subplots(2, 2, figsize=(11.5, 10.2), dpi=180)
    fig.suptitle("Maxon EC-4pole 30 — Slotless Air-Gap Winding, 2D Nonlinear Flux Density |B| & Flux Lines",
                 fontsize=13.5, fontweight="bold", y=0.975)

    vmax = 2.2
    levels_b = np.linspace(0.0, vmax, 45)
    tcf_last = None
    for ax, (tag, title) in zip(axes.flat, panels):
        xs, ys, tris, bnorm, az = load_mesh_and_field(os.path.join(FIELDS_DIR, tag))
        triang = mtri.Triangulation(xs, ys, tris)
        b_clip = np.clip(bnorm, 0.0, vmax)
        tcf = ax.tricontourf(triang, b_clip, levels=levels_b, cmap="inferno", extend="max")
        tcf_last = tcf
        # Flux lines (Az equicontours)
        az_max = np.max(np.abs(az))
        if az_max > 0:
            az_lvls = np.linspace(-az_max * 0.92, az_max * 0.92, 18)
            ax.tricontour(triang, az, levels=az_lvls, colors="#e6edf3", linewidths=0.45, alpha=0.55)

        # Clean geometric reference circles (shaft, rotor OD, stator bore, stator OD, housing OD)
        for rad, ls, col, lw in [
            (2.5, "-", "#94a3b8", 0.7),
            (5.0, "--", "#cbd5e1", 0.5),
            (9.0, "-", "#e2e8f0", 0.7),
            (9.25, ":", "#fde68a", 0.8),
            (10.75, ":", "#fde68a", 0.8),
            (14.4, "-", "#94a3b8", 0.8),
            (15.0, "-", "#64748b", 1.1),
        ]:
            ax.add_patch(Circle((0, 0), rad, fill=False, linestyle=ls, edgecolor=col, linewidth=lw, alpha=0.75))

        b_peak = float(np.max(bnorm))
        ax.set_title(title, pad=8)
        ax.text(0.02, 0.03, f"max |B| = {b_peak:.2f} T", transform=ax.transAxes,
                fontsize=9, color=TEXT, bbox=dict(boxstyle="round,pad=0.25", fc="#0d1117cc", ec=GRID))
        ax.set_aspect("equal")
        ax.set_xlim(-15.8, 15.8)
        ax.set_ylim(-15.8, 15.8)
        ax.set_xlabel("x (mm)")
        ax.set_ylabel("y (mm)")

    fig.subplots_adjust(left=0.07, right=0.87, top=0.92, bottom=0.06, wspace=0.22, hspace=0.24)
    cax = fig.add_axes([0.895, 0.12, 0.022, 0.76])
    cbar = fig.colorbar(tcf_last, cax=cax)
    cbar.set_label("Flux density |B| (T)", fontsize=10.5)
    cbar.set_ticks([0.0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.2])
    out = os.path.join(SHOTS_DIR, "fea-flux-maps.png")
    fig.savefig(out, facecolor=BG)
    plt.close(fig)
    print("Saved", out)


def plot_bemf():
    th = np.array(fea["waveforms_180deg"]["theta_mech_deg"])
    ea = np.array(raw["ea_ref"])
    eb = np.array(raw["eb_ref"])
    ec = np.array(raw["ec_ref"])
    eab = np.array(raw["eab_ref"])

    # Fundamental sine of e_A for shape comparison
    h1_ph = raw["harm_ph"]["fundamental"] * (raw["rpm_ref"] * 2 * math.pi / 60.0)
    ea_fund = -h1_ph * np.sin(2.0 * np.deg2rad(th))

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12.2, 4.8), dpi=180, gridspec_kw={"width_ratios": [1.55, 1.0]})
    fig.suptitle("Open-Circuit Back-EMF at 10,000 rpm (One Electrical Period = 180° mech)", fontsize=13, fontweight="bold", y=0.98)

    ax1.plot(th, ea, color=CYAN, lw=2.0, label="Phase A ($e_A$)")
    ax1.plot(th, eb, color=AMBER, lw=1.7, label="Phase B ($e_B$)")
    ax1.plot(th, ec, color=EMERALD, lw=1.7, label="Phase C ($e_C$)")
    ax1.plot(th, eab, color=ROSE, lw=1.8, ls="--", alpha=0.9, label="Line-to-Line ($e_{AB}$)")
    ax1.plot(th, ea_fund, color="#ffffff", lw=1.0, ls=":", alpha=0.75, label="$e_A$ fundamental")
    ax1.axhline(0, color=MUTED, lw=0.7, alpha=0.5)
    ax1.set_xlim(0, 180)
    ax1.set_ylim(-18, 18)
    ax1.set_xticks([0, 30, 60, 90, 120, 150, 180])
    ax1.set_xlabel("Rotor mechanical angle θ (deg)")
    ax1.set_ylabel("Back-EMF (V)")
    ax1.set_title(f"Waveforms  ($K_{{e,LL}}$ fund = {fea['calibration']['Ke_ll_fundamental_V_per_rads']*1e3:.2f} mV·s/rad)")
    ax1.grid(True)
    ax1.legend(loc="lower right", fontsize=8.5, ncol=2)

    # Harmonics bar chart (odd harmonics 1, 3, 5, 7, 9, 11, 13)
    orders = [1, 3, 5, 7, 9, 11, 13]
    h_ph = raw["harm_ph"]["harmonics"]
    h_ll = raw["harm_ll"]["harmonics"]
    vals_ph = [h_ph[str(k)] / h_ph["1"] * 100.0 for k in orders]
    vals_ll = [h_ll[str(k)] / h_ll["1"] * 100.0 for k in orders]

    x = np.arange(len(orders))
    w = 0.36
    b1 = ax2.bar(x - w/2, vals_ph, width=w, color=CYAN, label=f"Phase (THD = {raw['harm_ph']['thd_pct']:.1f}%)")
    b2 = ax2.bar(x + w/2, vals_ll, width=w, color=ROSE, label=f"Line-to-Line (THD = {raw['harm_ll']['thd_pct']:.1f}%)")
    for rect, val in zip(b1, vals_ph):
        if val >= 1.5 and val < 99:
            ax2.text(rect.get_x() + rect.get_width()/2, val + 1.5, f"{val:.1f}%", ha="center", va="bottom", fontsize=8, color=CYAN)
    ax2.set_xticks(x)
    ax2.set_xticklabels([f"H{k}" for k in orders])
    ax2.set_ylim(0, 112)
    ax2.set_xlabel("Electrical harmonic order")
    ax2.set_ylabel("Amplitude (% of fundamental)")
    ax2.set_title(f"Harmonics: phase H3 {h_ph['3']/h_ph['1']*100:.1f}%, LL THD {raw['harm_ll']['thd_pct']:.1f}%")
    ax2.grid(True, axis="y")
    ax2.legend(loc="upper right", fontsize=8.5)

    fig.tight_layout(rect=[0, 0, 1, 0.94])
    out = os.path.join(SHOTS_DIR, "fea-bemf.png")
    fig.savefig(out, facecolor=BG)
    plt.close(fig)
    print("Saved", out)


def plot_cogging():
    th = np.array(fea["waveforms_180deg"]["theta_mech_deg"])
    tc = np.array(fea["waveforms_180deg"]["cogging_Nm"]) * 1e3  # mNm
    pp = float(np.ptp(tc[:-1]))

    fig, ax = plt.subplots(figsize=(10.0, 4.4), dpi=180)
    ax.plot(th, tc, color=AMBER, lw=2.0, label=f"Cogging torque (p-p = {pp:.2f} mN·m)")
    ax.fill_between(th, 0, tc, color=AMBER, alpha=0.14)
    ax.axhline(0, color=MUTED, lw=0.8)
    for k in range(0, 181, 30):
        ax.axvline(k, color=GRID, lw=0.8, ls=":")
    ax.set_xlim(0, 180)
    ax.set_ylim(-6, 6)
    ax.set_xticks([0, 30, 60, 90, 120, 150, 180])
    ax.set_xlabel("Rotor mechanical angle θ (deg)")
    ax.set_ylabel("Cogging torque (mN·m)")
    ax.set_title("Open-Circuit Cogging Torque — Slotless Stator (near zero; residual is numerical)")
    ax.grid(True)
    ax.legend(loc="upper right")
    ax.text(0.015, 0.035,
            "Smooth stator ring: no slot openings, so cogging is ~0 (compare 48.98 mN·m p-p for the slotted model).",
            transform=ax.transAxes, fontsize=8.5, color=MUTED)
    fig.tight_layout()
    out = os.path.join(SHOTS_DIR, "fea-cogging.png")
    fig.savefig(out, facecolor=BG)
    plt.close(fig)
    print("Saved", out)


def plot_torque_angle():
    th180 = np.array(fea["waveforms_180deg"]["theta_mech_deg"])
    t10 = np.array(fea["waveforms_180deg"]["torque_10A_Nm"]) * 1e3
    tcog = np.array(fea["waveforms_180deg"]["cogging_Nm"]) * 1e3
    t10_bemf = np.array(raw["t_10_bemf"]) * 1e3

    th60 = np.array(fea["stall_waveforms_60deg"]["theta_mech_deg"])
    tstall = np.array(fea["stall_waveforms_60deg"]["torque_Nm"])

    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(10.5, 7.6), dpi=180)
    fig.suptitle("Electromagnetic Torque vs Rotor Angle (Blueprint §3.5 Commutation, MMF at θ + 45°)",
                 fontsize=13, fontweight="bold", y=0.98)

    # Top: 10 A
    t10_avg = fea["summary"]["torque_10A_avg_mNm"]
    ax1.plot(th180, t10, color=CYAN, lw=2.0, label=f"Total FEA torque @ 10 A (avg = {t10_avg:.2f} mN·m, ripple = {fea['summary']['torque_10A_ripple_pct']:.1f}%)")
    ax1.plot(th180, t10 - tcog, color=EMERALD, lw=1.6, ls="--", label="EM torque (cogging subtracted)")
    ax1.plot(th180, t10_bemf, color=VIOLET, lw=1.3, ls=":", label="Cross-check Σ(dλ_k/dθ)·i_k")
    ax1.axhline(137.0, color=ROSE, lw=1.3, ls="-.", label=f"Datasheet K × 10 A = 137.0 mN·m ({fea['calibration']['K_error_pct']:+.2f}% match)")
    ax1.set_xlim(0, 180)
    ax1.set_xticks([0, 30, 60, 90, 120, 150, 180])
    ax1.set_xlabel("Rotor mechanical angle θ (deg)")
    ax1.set_ylabel("Torque (mN·m)")
    ax1.set_title("Reference Current: I = 10.0 A (Linear Regime)")
    ax1.grid(True)
    ax1.legend(loc="lower right", fontsize=8.5, ncol=2)

    # Bottom: Stall 235.3 A
    ts_avg = fea["summary"]["stall_torque_avg_Nm"]
    ax2.plot(th60, tstall, color=AMBER, lw=2.2, label=f"FEA stall torque @ 235.3 A (avg = {ts_avg:.3f} N·m, min = {fea['summary']['stall_torque_min_Nm']:.3f}, max = {fea['summary']['stall_torque_max_Nm']:.3f})")
    ax2.axhline(ts_avg, color=AMBER, lw=1.1, ls="--", alpha=0.8)
    ax2.axhline(3.22, color=ROSE, lw=1.5, ls="-.", label="Linear blueprint stall torque K·(V/R0) = 3.22 N·m (no saturation)")
    ax2.fill_between(th60, tstall, 3.22, color=ROSE, alpha=0.10, label=f"Difference from linear model (K change {fea['summary']['K_saturation_drop_pct']:+.1f}%)")
    ax2.set_xlim(0, 60)
    ax2.set_ylim(2.6, 3.55)
    ax2.set_xticks([0, 10, 20, 30, 40, 50, 60])
    ax2.set_xlabel("Rotor mechanical angle θ (deg) — two full 30° torque-ripple periods")
    ax2.set_ylabel("Starting / Stall torque (N·m)")
    ax2.set_title("Starting Torque at Stall Current: I = V / R0 = 235.3 A (Negligible Saturation)")
    ax2.grid(True)
    ax2.legend(loc="lower right", fontsize=8.5)

    fig.tight_layout(rect=[0, 0, 1, 0.955])
    out = os.path.join(SHOTS_DIR, "fea-torque-angle.png")
    fig.savefig(out, facecolor=BG)
    plt.close(fig)
    print("Saved", out)


def plot_torque_current():
    sat = fea["torque_vs_current"]
    curr = np.array([r["current_A"] for r in sat])
    t_avg = np.array([r["torque_avg_Nm"] for r in sat])
    t_min = np.array([r["torque_min_Nm"] for r in sat])
    t_max = np.array([r["torque_max_Nm"] for r in sat])
    k_eff = np.array([r["K_eff_Nm_per_A"] for r in sat]) * 1e3  # mNm/A

    t_lin = 0.01370 * curr

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12.2, 4.9), dpi=180)
    fig.suptitle("Torque vs Current & Magnetic Saturation (0 → 235.3 A Stall)", fontsize=13, fontweight="bold", y=0.98)

    # Left: T vs I
    ax1.plot(curr, t_lin, color=ROSE, lw=1.6, ls="--", label="Linear model: T = 0.01370 · I")
    ax1.fill_between(curr, t_min, t_max, color=CYAN, alpha=0.18, label="FEA min–max angle ripple band")
    ax1.plot(curr, t_avg, color=CYAN, lw=2.3, marker="o", ms=4.5, label="Nonlinear FEA avg torque")
    ax1.axvline(7.61, color=EMERALD, lw=1.1, ls=":", label="Max continuous current (7.61 A)")
    ax1.axvline(235.29, color=AMBER, lw=1.1, ls=":", label="Stall current V/R0 (235.3 A)")
    ax1.annotate(f"Stall FEA: {t_avg[-1]:.2f} N·m\n(vs 3.22 N·m linear)",
                 xy=(curr[-1], t_avg[-1]), xytext=(135, 1.15),
                 arrowprops=dict(arrowstyle="->", color=AMBER, lw=1.2),
                 fontsize=9, color=TEXT, bbox=dict(boxstyle="round,pad=0.3", fc="#0d1117", ec=AMBER))
    ax1.set_xlim(0, 245)
    ax1.set_ylim(0, 3.45)
    ax1.set_xlabel("Phase current magnitude i (A)")
    ax1.set_ylabel("Electromagnetic torque (N·m)")
    ax1.set_title("Torque–Current Characteristic")
    ax1.grid(True)
    ax1.legend(loc="upper left", fontsize=8.5)

    # Right: K_eff vs I
    mask = curr > 0
    ax2.plot(curr[mask], k_eff[mask], color=AMBER, lw=2.3, marker="s", ms=4.5, label="Effective $K(i) = T_{avg}/i$")
    ax2.axhline(13.70, color=ROSE, lw=1.4, ls="--", label="Datasheet K = 13.70 mN·m/A")
    ax2.axvline(7.61, color=EMERALD, lw=1.1, ls=":", label="Max continuous (7.61 A)")
    ax2.set_xlim(0, 245)
    ax2.set_ylim(12.0, 15.0)
    ax2.set_xlabel("Phase current magnitude i (A)")
    ax2.set_ylabel("Effective torque constant $K_{eff}$ (mN·m/A)")
    ax2.set_title(f"Effective K(i): {fea['summary']['K_saturation_drop_pct']:+.1f}% at 235.3 A")
    ax2.grid(True)
    ax2.legend(loc="upper right", fontsize=8.5)

    fig.tight_layout(rect=[0, 0, 1, 0.94])
    out = os.path.join(SHOTS_DIR, "fea-torque-current.png")
    fig.savefig(out, facecolor=BG)
    plt.close(fig)
    print("Saved", out)


if __name__ == "__main__":
    plot_flux_maps()
    plot_bemf()
    plot_cogging()
    plot_torque_angle()
    plot_torque_current()
