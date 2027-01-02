"""
Parallel Gmsh + GetDP 2D nonlinear magnetostatic FEA runner for Maxon EC-4pole 30.
"""
import os
import math
import shutil
import tempfile
import subprocess
from concurrent.futures import ProcessPoolExecutor
import numpy as np

from motor_params import GEOM, phase_currents
from build_geo import generate_geo
from build_pro import generate_pro


def _read_scalar(path: str) -> float:
    with open(path) as f:
        for line in f:
            parts = line.strip().split()
            if len(parts) >= 2:
                return float(parts[1])
    raise RuntimeError(f"Could not parse scalar from {path}")


def solve_single(args):
    """
    Solve one (theta_deg, i_amp) operating point.
    args: dict with keys:
      theta_deg: float
      i_amp: float (0.0 for open-circuit)
      geom: dict (optional, defaults to GEOM)
      mesh_scale: float (default 1.0)
      export_fields: bool (default False)
      field_save_dir: str (optional, copy msh + _b.txt + _az.txt here if export_fields)
      tag: str (optional label)
      currents_override: tuple (ia, ib, ic) optional
    """
    theta_deg = float(args["theta_deg"])
    i_amp = float(args["i_amp"])
    geom = args.get("geom", GEOM)
    mesh_scale = float(args.get("mesh_scale", 1.0))
    export_fields = bool(args.get("export_fields", False))
    field_save_dir = args.get("field_save_dir", None)
    tag = args.get("tag", f"th{theta_deg:.2f}_i{i_amp:.2f}")

    if "currents_override" in args and args["currents_override"] is not None:
        ia, ib, ic = args["currents_override"]
    else:
        ia, ib, ic = phase_currents(i_amp, math.radians(theta_deg))

    tmp = tempfile.mkdtemp(prefix="mfea_")
    try:
        geo_path = os.path.join(tmp, "m.geo")
        msh_path = os.path.join(tmp, "m.msh")
        pro_path = os.path.join(tmp, "m.pro")

        generate_geo(theta_deg, geo_path, geom=geom, mesh_scale=mesh_scale)
        generate_pro(pro_path, ia, ib, ic, geom=geom, out_prefix="res")

        r1 = subprocess.run(
            ["gmsh", "-2", "-format", "msh2", geo_path, "-o", msh_path, "-v", "1"],
            capture_output=True, text=True, check=True
        )
        cmd = ["getdp", pro_path, "-msh", msh_path, "-solve", "MagSta_a", "-pos", "GlobalQuantities", "-v", "1"]
        subprocess.run(cmd, capture_output=True, text=True, check=True)
        if export_fields:
            cmd2 = ["getdp", pro_path, "-msh", msh_path, "-pos", "FieldExport", "-v", "1"]
            subprocess.run(cmd2, capture_output=True, text=True, check=True)

        torque = _read_scalar(os.path.join(tmp, "res_torque.txt"))
        lam_a = _read_scalar(os.path.join(tmp, "res_fap.txt")) - _read_scalar(os.path.join(tmp, "res_fan.txt"))
        lam_b = _read_scalar(os.path.join(tmp, "res_fbp.txt")) - _read_scalar(os.path.join(tmp, "res_fbn.txt"))
        lam_c = _read_scalar(os.path.join(tmp, "res_fcp.txt")) - _read_scalar(os.path.join(tmp, "res_fcn.txt"))
        area_2 = _read_scalar(os.path.join(tmp, "res_area.txt"))

        out = {
            "theta_deg": theta_deg,
            "i_amp": i_amp,
            "ia": ia, "ib": ib, "ic": ic,
            "torque": torque,
            "lam_a": lam_a,
            "lam_b": lam_b,
            "lam_c": lam_c,
            "coil_area_2": area_2,
        }

        if export_fields and field_save_dir:
            os.makedirs(field_save_dir, exist_ok=True)
            shutil.copy2(msh_path, os.path.join(field_save_dir, f"{tag}.msh"))
            shutil.copy2(os.path.join(tmp, "res_b.txt"), os.path.join(field_save_dir, f"{tag}_b.txt"))
            shutil.copy2(os.path.join(tmp, "res_az.txt"), os.path.join(field_save_dir, f"{tag}_az.txt"))
            out["field_prefix"] = os.path.join(field_save_dir, tag)

        return out
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def run_batch(task_list, max_workers: int = 8):
    with ProcessPoolExecutor(max_workers=max_workers) as ex:
        return list(ex.map(solve_single, task_list))
