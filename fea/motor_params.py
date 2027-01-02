"""
Slotless (air-gap winding) model parameters for Maxon EC-4pole 30 (#305013).
Slotted predecessor lives in ./slotted/.
"""
import math

DATASHEET = {
    "name": "Maxon EC-4pole 30, 200 W, 24 V (#305013)",
    "p": 2, "Q": 6, "V_nom": 24.0,
    "R0": 0.102, "L_ll": 1.63e-5, "K": 0.01370,
    "no_load_rpm": 16700.0,
    "stall_current": 24.0 / 0.102,
    "stall_torque": 3.22,
    "housing_od_mm": 30.0, "housing_len_mm": 64.0, "shaft_od_mm": 5.0,
}

# Slotless cross-section (m). Radii chosen inside the 30 mm housing.
GEOM = {
    "R_sh": 2.5e-3,        # shaft radius
    "R_ry": 5.0e-3,        # rotor back-iron OD
    "R_m": 9.0e-3,         # magnet OD (4.0 mm thick NdFeB)
    "R_ag_in": 9.05e-3,     # Arkkio band inner (mechanical clearance 0.4 mm)
    "R_ag_out": 9.15e-3,    # Arkkio band outer
    "R_wi": 9.25e-3,        # winding inner radius
    "R_wo": 10.75e-3,       # winding outer radius (1.5 mm winding thickness)
    "R_so": 14.4e-3,       # stator back-iron OD (3.65 mm smooth yoke)
    "R_housing": 15.0e-3,
    "R_out": 18.0e-3,
    "pole_arc_deg": 80.0,  # magnet arc (alpha_p = 0.89)
    "L_stack": 47.28e-3,   # calibrated active stack length
    "N_c": 12,             # turns per coil (2 coils/phase in series => 24 turns/phase)
}

MU0 = 4.0 * math.pi * 1e-7
PM = {"grade": "NdFeB N42H (25 C)", "Br": 1.26, "mur": 1.05}

BH_M270_35A = [
    (0.00, 0.0), (0.10, 22.0), (0.20, 35.0), (0.30, 46.0), (0.40, 56.0),
    (0.50, 66.0), (0.60, 77.0), (0.70, 90.0), (0.80, 105.0), (0.90, 125.0),
    (1.00, 152.0), (1.10, 190.0), (1.20, 245.0), (1.30, 340.0), (1.40, 550.0),
    (1.50, 1050.0), (1.55, 1550.0), (1.60, 2350.0), (1.65, 3600.0), (1.70, 5400.0),
    (1.75, 7900.0), (1.80, 11200.0), (1.85, 15500.0), (1.90, 21000.0), (1.95, 28500.0),
    (2.00, 39000.0), (2.05, 55000.0), (2.10, 78000.0), (2.20, 145000.0), (2.40, 304000.0),
    (2.80, 622000.0), (3.50, 1179000.0), (5.00, 2373000.0),
]

def phase_currents(i_amp, theta_mech_rad):
    theta_e = DATASHEET["p"] * theta_mech_rad
    alpha_e = theta_e + math.pi / 2.0
    s = (2.0 / math.sqrt(3.0)) * i_amp
    return (s * math.cos(alpha_e),
            s * math.cos(alpha_e - 2.0 * math.pi / 3.0),
            s * math.cos(alpha_e - 4.0 * math.pi / 3.0))

def nu_b2_table():
    b1, h1 = BH_M270_35A[1]
    pts = [(0.0, h1 / b1)]
    for b, h in BH_M270_35A[1:]:
        pts.append((b * b, h / b))
    return pts

def coil_side_area(g=None):
    g = g or GEOM
    return (math.pi / 12.0) * (g["R_wo"] ** 2 - g["R_wi"] ** 2)
