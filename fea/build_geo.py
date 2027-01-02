"""Slotless Gmsh geometry: smooth stator ring, 12 winding bands of 30 deg."""
import math
from motor_params import GEOM

def generate_geo(theta_mech_deg, geo_path, geom=None, mesh_scale=1.0):
    g = geom or GEOM
    R = {k: g[k] for k in ("R_sh","R_ry","R_m","R_ag_in","R_ag_out","R_wi","R_wo","R_so","R_out")}
    lc_ag = 0.16e-3 * mesh_scale
    lc_core = 0.45e-3 * mesh_scale
    L = ['SetFactory("OpenCASCADE");']
    for k, v in R.items():
        L.append(f"{k} = {v:.8e};")
    L += [
        f"theta_deg = {theta_mech_deg:.8f};",
        f"lc_ag = {lc_ag:.8e};",
        f"lc_core = {lc_core:.8e};",
        "d_sh  = newreg; Disk(d_sh)  = {0,0,0, R_sh};",
        "d_ry  = newreg; Disk(d_ry)  = {0,0,0, R_ry};",
        "d_m   = newreg; Disk(d_m)   = {0,0,0, R_m};",
        "d_agi = newreg; Disk(d_agi) = {0,0,0, R_ag_in};",
        "d_ago = newreg; Disk(d_ago) = {0,0,0, R_ag_out};",
        "d_wi  = newreg; Disk(d_wi)  = {0,0,0, R_wi};",
        "d_wo  = newreg; Disk(d_wo)  = {0,0,0, R_wo};",
        "d_so  = newreg; Disk(d_so)  = {0,0,0, R_so};",
        "d_out = newreg; Disk(d_out) = {0,0,0, R_out};",
        "s_outer_air[] = BooleanDifference{ Surface{d_out}; Delete; }{ Surface{d_so}; };",
        "s_stator[]    = BooleanDifference{ Surface{d_so};  Delete; }{ Surface{d_wo}; };",
        "s_wind_ring[] = BooleanDifference{ Surface{d_wo};  Delete; }{ Surface{d_wi}; };",
        "s_ag_out[]    = BooleanDifference{ Surface{d_wi};  Delete; }{ Surface{d_ago}; };",
        "s_ag_mid[]    = BooleanDifference{ Surface{d_ago}; Delete; }{ Surface{d_agi}; };",
        "s_ag_in[]     = BooleanDifference{ Surface{d_agi}; Delete; }{ Surface{d_m}; };",
        "s_pm_ring[]   = BooleanDifference{ Surface{d_m};   Delete; }{ Surface{d_ry}; };",
        "s_ry[]        = BooleanDifference{ Surface{d_ry};  Delete; }{ Surface{d_sh}; };",
    ]
    half_arc = math.radians(g["pole_arc_deg"] / 2.0)
    Rb = g["R_m"] * 1.15
    mags = []
    for p in range(4):
        c = math.radians(theta_mech_deg + p * 90.0)
        pts = [(Rb*math.cos(c-half_arc), Rb*math.sin(c-half_arc)),
               (Rb*math.cos(c), Rb*math.sin(c)),
               (Rb*math.cos(c+half_arc), Rb*math.sin(c+half_arc))]
        L += [
            f"q0_{p} = newp; Point(q0_{p}) = {{0,0,0}};",
            f"q1_{p} = newp; Point(q1_{p}) = {{{pts[0][0]:.8e},{pts[0][1]:.8e},0}};",
            f"qm_{p} = newp; Point(qm_{p}) = {{{pts[1][0]:.8e},{pts[1][1]:.8e},0}};",
            f"q2_{p} = newp; Point(q2_{p}) = {{{pts[2][0]:.8e},{pts[2][1]:.8e},0}};",
            f"l1_{p} = newl; Line(l1_{p}) = {{q0_{p}, q1_{p}}};",
            f"c1_{p} = newl; Circle(c1_{p}) = {{q1_{p}, q0_{p}, qm_{p}}};",
            f"c2_{p} = newl; Circle(c2_{p}) = {{qm_{p}, q0_{p}, q2_{p}}};",
            f"l2_{p} = newl; Line(l2_{p}) = {{q2_{p}, q0_{p}}};",
            f"ll_{p} = newll; Curve Loop(ll_{p}) = {{l1_{p}, c1_{p}, c2_{p}, l2_{p}}};",
            f"sec_{p} = news; Plane Surface(sec_{p}) = {{ll_{p}}};",
            f"s_mag_{p}[] = BooleanIntersection{{ Surface{{s_pm_ring[]}}; }}{{ Surface{{sec_{p}}}; Delete; }};",
        ]
        mags.append(f"s_mag_{p}[]")
    L.append(f"s_pm_air[] = BooleanDifference{{ Surface{{s_pm_ring[]}}; Delete; }}{{ Surface{{{', '.join(mags)}}}; }};")

    # 12 radial cutting lines split the winding ring into 30 deg bands
    Rb2 = g["R_out"] * 1.05
    L.append("cut_lines[] = {};")
    for k in range(12):
        a = math.radians(k * 30.0)
        L += [
            f"k0_{k} = newp; Point(k0_{k}) = {{{g['R_wi']*0.99*math.cos(a):.8e},{g['R_wi']*0.99*math.sin(a):.8e},0}};",
            f"k1_{k} = newp; Point(k1_{k}) = {{{g['R_wo']*1.01*math.cos(a):.8e},{g['R_wo']*1.01*math.sin(a):.8e},0}};",
            f"kl_{k} = newl; Line(kl_{k}) = {{k0_{k}, k1_{k}}};",
            f"cut_lines[] += kl_{k};",
        ]
    L += [
        "all_surfs[] = {d_sh, s_ry[], s_mag_0[], s_mag_1[], s_mag_2[], s_mag_3[], s_pm_air[],",
        "  s_ag_in[], s_ag_mid[], s_ag_out[], s_wind_ring[], s_stator[], s_outer_air[]};",
        "frag[] = BooleanFragments{ Surface{all_surfs[]}; Delete; }{ Curve{cut_lines[]}; Delete; };",
        "p_shaft[] = {}; p_riron[] = {}; p_magn[] = {}; p_mags[] = {}; p_pmair[] = {};",
        "p_agin[] = {}; p_agmid[] = {}; p_agout[] = {}; p_siron[] = {}; p_outer[] = {};",
        "p_ap[] = {}; p_an[] = {}; p_bp[] = {}; p_bn[] = {}; p_cp[] = {}; p_cn[] = {};",
        "all_s[] = Surface{:};",
        "For i In {0:#all_s[]-1}",
        "  s = all_s[i];",
        "  cm[] = CenterOfMass Surface{s};",
        "  bb[] = BoundingBox Surface{s};",
        "  rcm = Sqrt(cm[0]*cm[0] + cm[1]*cm[1]);",
        "  If (rcm < 0.3e-3)",
        "    rmax = Max(Max(Abs(bb[0]), Abs(bb[3])), Max(Abs(bb[1]), Abs(bb[4])));",
        "    If (rmax < R_sh + 0.05e-3)",
        "      p_shaft[] += s;",
        "    ElseIf (rmax < R_ry + 0.05e-3)",
        "      p_riron[] += s;",
        "    ElseIf (rmax < R_ag_in + 0.02e-3)",
        "      p_agin[] += s;",
        "    ElseIf (rmax < R_ag_out + 0.02e-3)",
        "      p_agmid[] += s;",
        "    ElseIf (rmax < R_wi + 0.02e-3)",
        "      p_agout[] += s;",
        "    ElseIf (rmax < R_so + 0.05e-3)",
        "      p_siron[] += s;",
        "    Else",
        "      p_outer[] += s;",
        "    EndIf",
        "  ElseIf (rcm < R_ry)",
        "    p_riron[] += s;",
        "  ElseIf (rcm < R_m)",
        "    ang = Atan2(cm[1], cm[0]) * 180.0 / Pi;",
        "    If (ang < 0) ang += 360.0; EndIf",
        "    rel = Fmod(ang - theta_deg + 720.0 + 45.0, 360.0) - 45.0;",
        "    If (Abs(rel) < 25.0 || Abs(rel - 180.0) < 25.0)",
        "      p_magn[] += s;",
        "    ElseIf (Abs(rel - 90.0) < 25.0 || Abs(rel - 270.0) < 25.0)",
        "      p_mags[] += s;",
        "    Else",
        "      p_pmair[] += s;",
        "    EndIf",
        "  ElseIf (rcm < R_ag_in)",
        "    p_agin[] += s;",
        "  ElseIf (rcm < R_ag_out)",
        "    p_agmid[] += s;",
        "  ElseIf (rcm < R_wi)",
        "    p_agout[] += s;",
        "  ElseIf (rcm < R_wo)",
        "    ang = Atan2(cm[1], cm[0]) * 180.0 / Pi;",
        "    If (ang < 0) ang += 360.0; EndIf",
        "    b = Floor(ang / 30.0);",
        "    If (b == 0 || b == 6) p_ap[] += s; EndIf",
        "    If (b == 2 || b == 8) p_bp[] += s; EndIf",
        "    If (b == 4 || b == 10) p_cp[] += s; EndIf",
        "    If (b == 5 || b == 11) p_an[] += s; EndIf",
        "    If (b == 1 || b == 7) p_bn[] += s; EndIf",
        "    If (b == 3 || b == 9) p_cn[] += s; EndIf",
        "  ElseIf (rcm < R_so)",
        "    p_siron[] += s;",
        "  Else",
        "    p_outer[] += s;",
        "  EndIf",
        "EndFor",
        'Physical Surface("SHAFT", 100) = {p_shaft[]};',
        'Physical Surface("ROTOR_IRON", 101) = {p_riron[]};',
        'Physical Surface("MAG_N", 102) = {p_magn[]};',
        'Physical Surface("MAG_S", 103) = {p_mags[]};',
        'Physical Surface("AIR_ROTOR", 104) = {p_pmair[]};',
        'Physical Surface("AIR_AG_IN", 105) = {p_agin[]};',
        'Physical Surface("AIR_AG_MID", 106) = {p_agmid[]};',
        'Physical Surface("AIR_AG_OUT", 107) = {p_agout[]};',
        'Physical Surface("STATOR_IRON", 108) = {p_siron[]};',
        'Physical Surface("AIR_OUTER", 110) = {p_outer[]};',
        'Physical Surface("COIL_A_POS", 201) = {p_ap[]};',
        'Physical Surface("COIL_A_NEG", 202) = {p_an[]};',
        'Physical Surface("COIL_B_POS", 203) = {p_bp[]};',
        'Physical Surface("COIL_B_NEG", 204) = {p_bn[]};',
        'Physical Surface("COIL_C_POS", 205) = {p_cp[]};',
        'Physical Surface("COIL_C_NEG", 206) = {p_cn[]};',
        "b_all[] = Abs(Boundary{ Surface{p_outer[]}; });",
        "b_dirichlet[] = {};",
        "For i In {0:#b_all[]-1}",
        "  bb[] = BoundingBox Curve{b_all[i]};",
        "  rr = Max(Abs(bb[0]), Abs(bb[3]));",
        "  If (rr > R_so + 1e-3)",
        "    b_dirichlet[] += b_all[i];",
        "  EndIf",
        "EndFor",
        'Physical Curve("OUTER_BND", 300) = {b_dirichlet[]};',
        "Mesh.CharacteristicLengthMin = lc_ag * 0.7;",
        "Mesh.CharacteristicLengthMax = 0.9e-3;",
        "Field[1] = Distance;",
        "Field[1].CurvesList = {Abs(Boundary{ Surface{p_agmid[]}; })};",
        "Field[1].Sampling = 120;",
        "Field[2] = Threshold;",
        "Field[2].InField = 1;",
        "Field[2].SizeMin = lc_ag;",
        "Field[2].SizeMax = lc_core;",
        "Field[2].DistMin = 1.0e-3;",
        "Field[2].DistMax = 4.0e-3;",
        "Background Field = 2;",
        "Mesh.Algorithm = 6;",
    ]
    with open(geo_path, "w") as f:
        f.write("\n".join(L) + "\n")
