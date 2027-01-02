"""
Reproducible Blender 4.2 LTS procedural build script for the MotorLab 3D
Maxon EC-4pole 30, 200 W (#305013) schematic BLDC motor model.

Mechanical dimensions matched to the official Maxon EC-4pole 30 200 W datasheet
(https://avi-solutions.com/upload/specs/maxon/EC-4pole_30_200W.pdf):
  - Housing outer diameter: Ø30.0 mm (R = 0.0150 m), smooth cylindrical can
  - Housing body length:    64.0 mm (z = -0.032 .. +0.032 m)
  - Front output shaft:     Ø5.0 mm (R = 0.0025 m), 20.0 mm protrusion (+0.032 .. +0.052 m)
  - Front pilot boss:       Ø16.0 mm × 1.2 mm protrusion (on removable Housing_Front)
  - Front mounting holes:   4 × M3 tapped holes on Ø22.0 mm bolt circle (4 × 90°), flush
  - Rear pilot boss:        Ø16.0 mm × 2.1 mm protrusion
  - Rear shaft stub:        Ø4.0 mm / Ø5.0 mm, 14.5 mm protrusion (-0.032 .. -0.0465 m)
  - Rear cable exit:        bottom-rear strain-relief exit with 3 phase + sensor leads

Run from the repository root:
    blender -b -P assets-src/blender/build_motor.py

Exports:
    public/models/motor.glb
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    preview_path = None
    out_path = os.path.join(os.getcwd(), "public", "models", "motor.glb")
    i = 0
    while i < len(argv):
        if argv[i] == "--render-preview" and i + 1 < len(argv):
            preview_path = argv[i + 1]
            i += 2
        elif argv[i] == "--out" and i + 1 < len(argv):
            out_path = argv[i + 1]
            i += 2
        else:
            i += 1
    return out_path, preview_path


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, metallic=0.0, roughness=0.35):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def create_empty(name, parent=None, location=(0.0, 0.0, 0.0)):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.005
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def link_mesh(name, bm, mat, parent=None, smooth=True, auto_bevel=0.0, bevel_segments=2, edge_split=False):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent

    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True

    if auto_bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = auto_bevel
        mod.segments = bevel_segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32.0)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    if edge_split:
        es = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
        es.split_angle = math.radians(35.0)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=es.name)

    return obj


def add_lathe_profile(bm, profile_rz, segments=56, close_loop=True):
    """Revolve a 2D (radius, z) profile around the Z axis."""
    rings = []
    for r, z in profile_rz:
        if r <= 1e-7:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for s in range(segments):
                ang = (2.0 * math.pi * s) / segments
                ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
            rings.append(ring)

    n = len(rings)
    count = n if close_loop else n - 1
    for i in range(count):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        if len(r0) == 1 and len(r1) == 1:
            continue
        elif len(r0) == 1:
            for s in range(segments):
                try:
                    bm.faces.new((r0[0], r1[(s + 1) % segments], r1[s]))
                except ValueError:
                    pass
        elif len(r1) == 1:
            for s in range(segments):
                try:
                    bm.faces.new((r0[s], r0[(s + 1) % segments], r1[0]))
                except ValueError:
                    pass
        else:
            for s in range(segments):
                s2 = (s + 1) % segments
                try:
                    bm.faces.new((r0[s], r0[s2], r1[s2], r1[s]))
                except ValueError:
                    pass


def build_arc_prism(r_in, r_out, angle_center, angle_span, z0, z1, arc_segs=18):
    """Create a curved cylindrical arc segment along Z."""
    bm = bmesh.new()
    a0 = angle_center - angle_span * 0.5
    a1 = angle_center + angle_span * 0.5

    bot_in, bot_out, top_in, top_out = [], [], [], []
    for i in range(arc_segs + 1):
        a = a0 + (a1 - a0) * (i / arc_segs)
        ca, sa = math.cos(a), math.sin(a)
        bot_in.append(bm.verts.new((r_in * ca, r_in * sa, z0)))
        bot_out.append(bm.verts.new((r_out * ca, r_out * sa, z0)))
        top_in.append(bm.verts.new((r_in * ca, r_in * sa, z1)))
        top_out.append(bm.verts.new((r_out * ca, r_out * sa, z1)))

    for i in range(arc_segs):
        bm.faces.new((bot_out[i], bot_out[i + 1], top_out[i + 1], top_out[i]))
        bm.faces.new((bot_in[i + 1], bot_in[i], top_in[i], top_in[i + 1]))
        bm.faces.new((top_in[i], top_out[i], top_out[i + 1], top_in[i + 1]))
        bm.faces.new((bot_out[i], bot_in[i], bot_in[i + 1], bot_out[i + 1]))

    bm.faces.new((bot_in[0], bot_out[0], top_out[0], top_in[0]))
    bm.faces.new((bot_out[-1], bot_in[-1], top_in[-1], top_out[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_stator_lamination_slice(bm, z0, z1, r_outer=0.0137, r_yoke_in=0.0117, r_bore=0.0085, n_teeth=6):
    """Add one laminated silicon-steel stator slice with 6 T-shaped teeth at k*60 deg."""
    segs = 48
    bo, bi, to, ti = [], [], [], []
    for s in range(segs):
        a = (2.0 * math.pi * s) / segs
        ca, sa = math.cos(a), math.sin(a)
        bo.append(bm.verts.new((r_outer * ca, r_outer * sa, z0)))
        bi.append(bm.verts.new((r_yoke_in * ca, r_yoke_in * sa, z0)))
        to.append(bm.verts.new((r_outer * ca, r_outer * sa, z1)))
        ti.append(bm.verts.new((r_yoke_in * ca, r_yoke_in * sa, z1)))

    for s in range(segs):
        s2 = (s + 1) % segs
        bm.faces.new((bo[s], bo[s2], to[s2], to[s]))
        bm.faces.new((bi[s2], bi[s], ti[s], ti[s2]))
        bm.faces.new((ti[s], to[s], to[s2], ti[s2]))
        bm.faces.new((bo[s], bi[s], bi[s2], bo[s2]))

    tooth_half_w = 0.00145
    shoe_r_back = r_bore + 0.00095

    for k in range(n_teeth):
        ang = math.radians(k * 60.0)
        rot = Matrix.Rotation(ang, 4, "Z")

        neck_pts = [
            (shoe_r_back - 0.0002, -tooth_half_w),
            (r_yoke_in + 0.0003, -tooth_half_w),
            (r_yoke_in + 0.0003, tooth_half_w),
            (shoe_r_back - 0.0002, tooth_half_w),
        ]
        bot_v = [bm.verts.new(rot @ Vector((x, y, z0))) for x, y in neck_pts]
        top_v = [bm.verts.new(rot @ Vector((x, y, z1))) for x, y in neck_pts]
        bm.faces.new((top_v[0], top_v[1], top_v[2], top_v[3]))
        bm.faces.new((bot_v[3], bot_v[2], bot_v[1], bot_v[0]))
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((bot_v[i], bot_v[j], top_v[j], top_v[i]))

        shoe_segs = 6
        shoe_span = math.radians(40.0)
        s_bi, s_bo, s_ti, s_to = [], [], [], []
        for i in range(shoe_segs + 1):
            a = ang - shoe_span * 0.5 + shoe_span * (i / shoe_segs)
            ca, sa = math.cos(a), math.sin(a)
            s_bi.append(bm.verts.new((r_bore * ca, r_bore * sa, z0)))
            s_bo.append(bm.verts.new((shoe_r_back * ca, shoe_r_back * sa, z0)))
            s_ti.append(bm.verts.new((r_bore * ca, r_bore * sa, z1)))
            s_to.append(bm.verts.new((shoe_r_back * ca, shoe_r_back * sa, z1)))
        for i in range(shoe_segs):
            bm.faces.new((s_bo[i], s_bo[i + 1], s_to[i + 1], s_to[i]))
            bm.faces.new((s_bi[i + 1], s_bi[i], s_ti[i], s_ti[i + 1]))
            bm.faces.new((s_ti[i], s_to[i], s_to[i + 1], s_ti[i + 1]))
            bm.faces.new((s_bo[i], s_bi[i], s_bi[i + 1], s_bo[i + 1]))
        bm.faces.new((s_bi[0], s_bo[0], s_to[0], s_ti[0]))
        bm.faces.new((s_bo[-1], s_bi[-1], s_ti[-1], s_to[-1]))


def build_wound_coil_bm(angle_rad, r_start=0.0096, r_end=0.0115, half_y=0.00175, z_center=0.004, half_z=0.0185):
    """
    Build realistic multi-turn wound copper wire geometry wrapped around a stator tooth
    with rounded end-turns extending cleanly toward the front opening.
    """
    bm = bmesh.new()
    rot = Matrix.Rotation(angle_rad, 4, "Z")

    wire_r = 0.00034
    tube_segs = 6
    layers = [
        (half_y + wire_r * 1.15, half_z + wire_r * 1.1),
        (half_y + wire_r * 3.05, half_z + wire_r * 2.8),
    ]
    n_radial = 3
    corner_r = 0.0012

    def rounded_rect_loop(hy, hz, x_pos, corner_segs=2):
        pts = []
        corners = [
            (hy - corner_r, z_center + hz - corner_r, 0.0, math.pi * 0.5),
            (-(hy - corner_r), z_center + hz - corner_r, math.pi * 0.5, math.pi),
            (-(hy - corner_r), z_center - (hz - corner_r), math.pi, math.pi * 1.5),
            (hy - corner_r, z_center - (hz - corner_r), math.pi * 1.5, math.pi * 2.0),
        ]
        for cy, cz, a0, a1 in corners:
            for s in range(corner_segs + 1):
                a = a0 + (a1 - a0) * (s / corner_segs)
                pts.append(Vector((x_pos, cy + corner_r * math.cos(a), cz + corner_r * math.sin(a))))
        return pts

    for layer_idx, (hy, hz) in enumerate(layers):
        for ri in range(n_radial):
            t = (ri + 0.5) / n_radial
            x_pos = r_start + (r_end - r_start) * t + (layer_idx * 0.00016 - 0.00008)
            path = rounded_rect_loop(hy, hz, x_pos, corner_segs=2)
            m = len(path)
            rings = []
            for i in range(m):
                p_prev = path[(i - 1) % m]
                p_curr = path[i]
                p_next = path[(i + 1) % m]
                tangent = (p_next - p_prev).normalized()
                normal = Vector((1.0, 0.0, 0.0))
                binormal = tangent.cross(normal).normalized()
                ring = []
                for ts in range(tube_segs):
                    ang = (2.0 * math.pi * ts) / tube_segs
                    offset = (normal * math.cos(ang) + binormal * math.sin(ang)) * wire_r
                    ring.append(bm.verts.new(rot @ (p_curr + offset)))
                rings.append(ring)

            for i in range(m):
                r0 = rings[i]
                r1 = rings[(i + 1) % m]
                for ts in range(tube_segs):
                    ts2 = (ts + 1) % tube_segs
                    bm.faces.new((r0[ts], r0[ts2], r1[ts2], r1[ts]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def add_cylinder_along_z(bm, radius, z0, z1, cx=0.0, cy=0.0, segs=20):
    res = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius,
        radius2=radius,
        depth=abs(z1 - z0),
    )
    bmesh.ops.translate(bm, vec=(cx, cy, (z0 + z1) * 0.5), verts=res["verts"])




def build_housing_cutaway(r_in=0.0137, r_out=0.0150, z_rear=-0.032, z_cut=-0.014, z_front=0.032, cut_start_deg=-15.0, cut_end_deg=95.0):
    """
    Build a solid 110° quarter-section cutaway of the smooth cylindrical housing can
    plus separate watertight cross-section cap faces so the cut wall never looks hollow.
    """
    bm_body = bmesh.new()
    bm_caps = bmesh.new()

    # 1. Rear closed 360° section (z_rear .. z_cut) including rear Ø16×2.1 mm pilot boss
    rear_profile = [
        (0.0030, z_rear - 0.0021),
        (0.0077, z_rear - 0.0021),
        (0.0080, z_rear - 0.0018),
        (0.0080, z_rear),
        (r_out - 0.00045, z_rear),
        (r_out, z_rear + 0.00045),
        (r_out, -0.0242),
        (r_out - 0.0002, -0.0240),
        (r_out - 0.0002, -0.0236),
        (r_out, -0.0234),
        (r_out, z_cut),
        (r_in, z_cut),
        (r_in, -0.0265),
        (0.0030, -0.0265),
    ]
    add_lathe_profile(bm_body, rear_profile, segments=56, close_loop=True)

    # 2. Front 250° open-window barrel arc (from cut_end_deg around to cut_start_deg + 360)
    a_start = math.radians(cut_end_deg)
    a_end = math.radians(cut_start_deg + 360.0)
    arc_segs = 44

    # Outer & inner wall vertices at z_cut, z_front - chamfer, z_front
    ch = 0.00045
    ring_specs = [
        (r_out, z_cut),
        (r_out, z_front - ch),
        (r_out - ch, z_front),
        (r_in + 0.0001, z_front),
        (r_in, z_front - 0.0003),
        (r_in, z_cut),
    ]
    # Build grid of vertices: rings[ring_i][seg_j]
    rings = []
    for r_val, z_val in ring_specs:
        row = []
        for j in range(arc_segs + 1):
            a = a_start + (a_end - a_start) * (j / arc_segs)
            row.append(bm_body.verts.new((r_val * math.cos(a), r_val * math.sin(a), z_val)))
        rings.append(row)

    n_rings = len(rings)
    for ri in range(n_rings - 1):
        r0 = rings[ri]
        r1 = rings[ri + 1]
        for j in range(arc_segs):
            bm_body.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))

    bmesh.ops.recalc_face_normals(bm_body, faces=bm_body.faces)

    # 3. Solid watertight cross-section caps (bm_caps) on both axial cut planes + back step wall
    # Radial cut cap at a_start (cut_end_deg = +95°) and a_end (cut_start_deg = -15°)
    for ang, flip in ((a_start, False), (a_end, True)):
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (r_out * ca, r_out * sa, z_cut),
            (r_out * ca, r_out * sa, z_front - ch),
            ((r_out - ch) * ca, (r_out - ch) * sa, z_front),
            ((r_in + 0.0001) * ca, (r_in + 0.0001) * sa, z_front),
            (r_in * ca, r_in * sa, z_front - 0.0003),
            (r_in * ca, r_in * sa, z_cut),
        ]
        verts = [bm_caps.verts.new(p) for p in pts]
        if flip:
            verts.reverse()
        bm_caps.faces.new(verts)

    # Back-step axial cap at z = z_cut across the cutaway window (cut_start_deg .. cut_end_deg)
    win_a0 = math.radians(cut_start_deg)
    win_a1 = math.radians(cut_end_deg)
    win_segs = 18
    in_v, out_v = [], []
    for j in range(win_segs + 1):
        a = win_a0 + (win_a1 - win_a0) * (j / win_segs)
        ca, sa = math.cos(a), math.sin(a)
        in_v.append(bm_caps.verts.new((r_in * ca, r_in * sa, z_cut)))
        out_v.append(bm_caps.verts.new((r_out * ca, r_out * sa, z_cut)))
    for j in range(win_segs):
        bm_caps.faces.new((in_v[j], out_v[j], out_v[j + 1], in_v[j + 1]))

    bmesh.ops.recalc_face_normals(bm_caps, faces=bm_caps.faces)
    return bm_body, bm_caps


def build_motor():
    clear_scene()

    # --- PBR Materials matched to real Maxon EC-4pole 30 satin stainless/aluminum finish ---
    # Satin brushed aluminum/stainless housing (no mirror chrome!)
    mat_housing = make_material("SatinAluminumCan", (0.44, 0.47, 0.51), metallic=0.88, roughness=0.33)
    mat_housing_seam = make_material("HousingEngravedBand", (0.14, 0.16, 0.19), metallic=0.70, roughness=0.46)
    mat_cutaway_cap = make_material("CutawaySectionCap", (0.24, 0.27, 0.31), metallic=0.82, roughness=0.42)
    mat_housing_front = make_material("FrontFlangeAlum", (0.48, 0.51, 0.55), metallic=0.88, roughness=0.30)
    mat_tapped_hole = make_material("TappedHoleDark", (0.035, 0.04, 0.048), metallic=0.55, roughness=0.55)

    # Ground steel Ø5 mm shaft & rotor back-iron
    mat_shaft = make_material("GroundSteelShaft", (0.62, 0.65, 0.69), metallic=0.92, roughness=0.22)
    mat_backiron = make_material("RotorBackIron", (0.08, 0.095, 0.115), metallic=0.86, roughness=0.32)
    mat_laminations = make_material("SiliconSteelLaminations", (0.11, 0.125, 0.145), metallic=0.84, roughness=0.40)

    # Subtle, muted metallic NdFeB magnet materials
    mat_mag_n = make_material("MagnetNorth", (0.18, 0.045, 0.048), metallic=0.62, roughness=0.34)
    mat_mag_s = make_material("MagnetSouth", (0.040, 0.085, 0.165), metallic=0.62, roughness=0.34)
    mat_index = make_material("IndexMarkMat", (0.80, 0.84, 0.88), metallic=0.35, roughness=0.24)

    # Rear cable exit & insulated phase/sensor leads (red, black, white + sensor grey/blue)
    mat_grommet = make_material("CableGrommet", (0.025, 0.027, 0.032), metallic=0.0, roughness=0.70)
    mat_wire_red = make_material("LeadRed", (0.36, 0.04, 0.04), metallic=0.0, roughness=0.48)
    mat_wire_black = make_material("LeadBlack", (0.022, 0.024, 0.028), metallic=0.0, roughness=0.50)
    mat_wire_white = make_material("LeadWhite", (0.68, 0.70, 0.72), metallic=0.0, roughness=0.48)
    mat_wire_blue = make_material("LeadBlue", (0.05, 0.15, 0.34), metallic=0.0, roughness=0.48)

    # Lock clamp (machined dark steel + muted satin brass pad)
    mat_clamp_body = make_material("LockClampBody", (0.06, 0.072, 0.09), metallic=0.86, roughness=0.30)
    mat_clamp_pad = make_material("LockClampBrass", (0.36, 0.23, 0.08), metallic=0.78, roughness=0.32)

    # Motor body spans z = -0.032 to +0.032 m (64.0 mm exact datasheet length)
    Z_REAR = -0.032
    Z_FRONT = 0.032

    # --- 1. ROTOR (origin on rotation axis, +Z shaft axis) ---
    rotor_root = create_empty("Rotor")

    # Precision-ground Ø5.0 mm shaft: 20.0 mm front protrusion (+0.032..+0.052) + rear 14.5 mm stub (-0.032..-0.0465)
    # Sharp 0.35 mm 45° end chamfer (NOT a rounded capsule!)
    bm_shaft = bmesh.new()
    shaft_profile = [
        (0.0, -0.0465),
        (0.00175, -0.0465),
        (0.0020, -0.0462),   # Ø4.0 mm rear encoder shaft tip
        (0.0020, -0.0435),
        (0.0025, -0.0432),   # Ø5.0 mm step
        (0.0025, 0.05165),   # Ø5.0 mm main shaft through rotor to +52 mm (20 mm protrusion)
        (0.00215, 0.0520),   # crisp 0.35 mm 45° chamfer
        (0.0, 0.0520),
    ]
    add_lathe_profile(bm_shaft, shaft_profile, segments=36, close_loop=False)
    bmesh.ops.recalc_face_normals(bm_shaft, faces=bm_shaft.faces)
    link_mesh("Rotor_Shaft", bm_shaft, mat_shaft, parent=rotor_root, smooth=True, edge_split=True)

    # Subtle machined flat/index line on the front shaft (+X side)
    bm_flat = bmesh.new()
    bmesh.ops.create_cube(bm_flat, size=1.0)
    bmesh.ops.scale(bm_flat, vec=(0.00025, 0.0012, 0.014), verts=bm_flat.verts)
    bmesh.ops.translate(bm_flat, vec=(0.0024, 0.0, 0.0435), verts=bm_flat.verts)
    link_mesh("Rotor_ShaftFlat", bm_flat, mat_backiron, parent=rotor_root, smooth=False)

    # Chamfered rotor back-iron sleeve (R = 5.5 mm, z = -0.018..+0.025)
    bm_hub = bmesh.new()
    hub_profile = [
        (0.0025, -0.018),
        (0.0052, -0.018),
        (0.0055, -0.0174),
        (0.0055, 0.0244),
        (0.0051, 0.0250),
        (0.0040, 0.0250),
        (0.0038, 0.0242),
        (0.0030, 0.0242),
        (0.0028, 0.0250),
        (0.0025, 0.0250),
    ]
    add_lathe_profile(bm_hub, hub_profile, segments=44, close_loop=True)
    bmesh.ops.recalc_face_normals(bm_hub, faces=bm_hub.faces)
    link_mesh("Rotor_BackIron", bm_hub, mat_backiron, parent=rotor_root, smooth=True, edge_split=True)

    # 4 permanent magnet arc segments (2 pole pairs: N1 0°, S1 90°, N2 180°, S2 270°)
    magnet_specs = [
        ("Magnet_N1", 0.0, mat_mag_n),
        ("Magnet_S1", 90.0, mat_mag_s),
        ("Magnet_N2", 180.0, mat_mag_n),
        ("Magnet_S2", 270.0, mat_mag_s),
    ]
    for m_name, deg, m_mat in magnet_specs:
        bm_mag = build_arc_prism(
            r_in=0.00555,
            r_out=0.0078,
            angle_center=math.radians(deg),
            angle_span=math.radians(78.0),
            z0=-0.0175,
            z1=0.0245,
            arc_segs=18,
        )
        link_mesh(m_name, bm_mag, m_mat, parent=rotor_root, smooth=True, auto_bevel=0.00016, bevel_segments=2)

    # Crisp radial IndexMark on rotor front shoulder at θ = 0 (+X)
    bm_idx = bmesh.new()
    bmesh.ops.create_cube(bm_idx, size=1.0)
    bmesh.ops.scale(bm_idx, vec=(0.0026, 0.00045, 0.00035), verts=bm_idx.verts)
    bmesh.ops.translate(bm_idx, vec=(0.0048, 0.0, 0.02515), verts=bm_idx.verts)
    link_mesh("IndexMark", bm_idx, mat_index, parent=rotor_root, smooth=False)

    # --- 2. STATOR (laminated core + 6 wound copper coils at k*60°) ---
    stator_root = create_empty("Stator")

    # Laminated silicon-steel core stack (10 slices along z = -0.016..+0.022)
    bm_core = bmesh.new()
    n_slices = 10
    stack_z0 = -0.016
    stack_z1 = 0.022
    pitch = (stack_z1 - stack_z0) / n_slices
    slice_thick = pitch * 0.85
    for s in range(n_slices):
        sz0 = stack_z0 + s * pitch + (pitch - slice_thick) * 0.5
        sz1 = sz0 + slice_thick
        build_stator_lamination_slice(bm_core, sz0, sz1)
    bmesh.ops.recalc_face_normals(bm_core, faces=bm_core.faces)
    link_mesh("Stator_Core", bm_core, mat_laminations, parent=stator_root, smooth=False)

    # 6 wound copper coils at k*60° (A: 0/180, B: 60/240, C: 120/300)
    coil_specs = [
        ("Coil_A1", 0.0),
        ("Coil_B1", 60.0),
        ("Coil_C1", 120.0),
        ("Coil_A2", 180.0),
        ("Coil_B2", 240.0),
        ("Coil_C2", 300.0),
    ]
    for c_name, deg in coil_specs:
        c_mat = make_material(
            f"Copper_{c_name}",
            (0.48, 0.18, 0.06),
            metallic=0.90,
            roughness=0.26,
        )
        bm_coil = build_wound_coil_bm(math.radians(deg), z_center=0.003, half_z=0.0215)
        link_mesh(c_name, bm_coil, c_mat, parent=stator_root, smooth=True)

    # --- 3. HOUSING (smooth cylindrical Ø30 mm × 64 mm satin-aluminum can + solid capped cutaway) ---
    housing_root = create_empty("Housing")
    housing_full = create_empty("Housing_Full", parent=housing_root)

    bm_can = bmesh.new()
    can_profile = [
        # Rear pilot boss Ø16 mm × 2.1 mm protrusion (z = -0.0341 .. -0.032)
        (0.0030, -0.0341),
        (0.0077, -0.0341),
        (0.0080, -0.0338),
        (0.0080, Z_REAR),
        # Rear flat endbell out to Ø30 mm with crisp 0.45 mm chamfer
        (0.01455, Z_REAR),
        (0.0150, Z_REAR + 0.00045),
        # Subtle rear endbell seam groove (0.25 mm deep × 0.35 mm wide)
        (0.0150, -0.0242),
        (0.0148, -0.0240),
        (0.0148, -0.0236),
        (0.0150, -0.0234),
        # Smooth cylindrical outer barrel (Ø30.0 mm, zero bellows!)
        (0.0150, 0.0246),
        # Subtle front flange seam groove
        (0.0148, 0.0248),
        (0.0148, 0.0252),
        (0.0150, 0.0254),
        # Front edge crisp 0.45 mm chamfer
        (0.0150, Z_FRONT - 0.00045),
        (0.01455, Z_FRONT),
        # Front flange flat face inward to stator bore opening
        (0.0138, Z_FRONT),
        (0.0137, Z_FRONT - 0.0003),
        (0.0137, -0.0265),
        (0.0030, -0.0265),
    ]
    add_lathe_profile(bm_can, can_profile, segments=56, close_loop=True)
    bmesh.ops.recalc_face_normals(bm_can, faces=bm_can.faces)
    link_mesh("Housing_Can", bm_can, mat_housing, parent=housing_full, smooth=True, edge_split=True)

    # Two crisp thin laser-engraved ring lines framing the mid-barrel spec zone
    bm_band = bmesh.new()
    for z_ring in (-0.012, 0.012):
        ring_prof = [
            (0.01497, z_ring - 0.00035),
            (0.01503, z_ring - 0.00025),
            (0.01503, z_ring + 0.00025),
            (0.01497, z_ring + 0.00035),
        ]
        add_lathe_profile(bm_band, ring_prof, segments=56, close_loop=True)
    bmesh.ops.recalc_face_normals(bm_band, faces=bm_band.faces)
    link_mesh("Housing_LabelBand", bm_band, mat_housing_seam, parent=housing_full, smooth=True, edge_split=True)

    # Rear cable exit: neat black rubber strain-relief gland at bottom-rear (-Y, z=-0.032) + multi-lead bundle
    bm_grommet = bmesh.new()
    bmesh.ops.create_cube(bm_grommet, size=1.0)
    bmesh.ops.scale(bm_grommet, vec=(0.0085, 0.0038, 0.0055), verts=bm_grommet.verts)
    bmesh.ops.translate(bm_grommet, vec=(0.0, -0.0118, Z_REAR - 0.0022), verts=bm_grommet.verts)
    link_mesh("Housing_CableExit", bm_grommet, mat_grommet, parent=housing_root, smooth=False, auto_bevel=0.0005, bevel_segments=2)

    # 3 phase leads (red, black, white) + 2 sensor leads exiting rearward along -Z
    lead_specs = [
        ("Cable_Phase1", -0.0028, -0.0114, 0.00085, mat_wire_red),
        ("Cable_Phase2", -0.0009, -0.0114, 0.00085, mat_wire_black),
        ("Cable_Phase3", 0.0010, -0.0114, 0.00085, mat_wire_white),
        ("Cable_Hall1", 0.0027, -0.0110, 0.00055, mat_wire_blue),
        ("Cable_Hall2", 0.0027, -0.0122, 0.00055, mat_wire_black),
    ]
    for l_name, lx, ly, lr, l_mat in lead_specs:
        bm_lead = bmesh.new()
        add_cylinder_along_z(bm_lead, lr, Z_REAR - 0.024, Z_REAR - 0.002, cx=lx, cy=ly, segs=12)
        link_mesh(l_name, bm_lead, l_mat, parent=housing_root, smooth=True)

    # --- 4. HOUSING_FRONT (removable front flange cap with Ø16×1.2 mm pilot boss & 4 flush M3 holes on Ø22 mm BC) ---
    housing_front_root = create_empty("Housing_Front")

    bm_front = bmesh.new()
    front_profile = [
        (0.0032, Z_FRONT - 0.0012),
        (0.0137, Z_FRONT - 0.0012),
        (0.0137, Z_FRONT),
        (0.01455, Z_FRONT),
        (0.0080, Z_FRONT),
        # Exact datasheet Ø16.0 mm × 1.2 mm front pilot / bearing boss
        (0.0080, Z_FRONT + 0.0010),
        (0.0078, Z_FRONT + 0.0012),
        (0.0056, Z_FRONT + 0.0012),
        (0.0054, Z_FRONT + 0.0006),
        (0.0032, Z_FRONT + 0.0006),
    ]
    add_lathe_profile(bm_front, front_profile, segments=56, close_loop=True)
    bmesh.ops.recalc_face_normals(bm_front, faces=bm_front.faces)
    link_mesh("Housing_FrontCap", bm_front, mat_housing_front, parent=housing_front_root, smooth=True, edge_split=True)

    # 4 flush tapped M3 holes on Ø22 mm bolt circle (R = 0.0110 m, 4 × 90° at 45°, 135°, 225°, 315°)
    bm_holes = bmesh.new()
    for i in range(4):
        a = math.radians(45 + i * 90)
        hx = 0.0110 * math.cos(a)
        hy = 0.0110 * math.sin(a)
        # Flush dark-threaded recess (zero protrusion!)
        add_cylinder_along_z(bm_holes, 0.00145, Z_FRONT - 0.0008, Z_FRONT + 0.00005, cx=hx, cy=hy, segs=18)
    link_mesh("Housing_FrontM3Holes", bm_holes, mat_tapped_hole, parent=housing_front_root, smooth=True)

    # Also add subtle flush tapped-hole index marks on the front bevel rim (visible in Phase 3 open-front view)
    bm_rim_holes = bmesh.new()
    for i in range(4):
        a = math.radians(45 + i * 90)
        hx = 0.0142 * math.cos(a)
        hy = 0.0142 * math.sin(a)
        add_cylinder_along_z(bm_rim_holes, 0.00055, Z_FRONT - 0.0004, Z_FRONT + 0.00003, cx=hx, cy=hy, segs=14)
    link_mesh("Housing_RimAlignHoles", bm_rim_holes, mat_tapped_hole, parent=housing_full, smooth=True)

    # Quarter-section cutaway housing with watertight cross-section caps (Phase 4)
    bm_cut_body, bm_cut_caps = build_housing_cutaway()
    cutaway_obj = link_mesh("Housing_Cutaway", bm_cut_body, mat_housing, parent=housing_root, smooth=True, edge_split=True)
    link_mesh("Housing_Cutaway_Caps", bm_cut_caps, mat_cutaway_cap, parent=cutaway_obj, smooth=False)

    # --- 5. LOCK CLAMP (low-profile machined caliper at 12 o'clock on front rim) ---
    lock_clamp = create_empty("LockClamp", location=(0.0, 0.0158, 0.0255))

    bm_clamp_body = bmesh.new()
    bmesh.ops.create_cube(bm_clamp_body, size=1.0)
    bmesh.ops.scale(bm_clamp_body, vec=(0.0060, 0.0022, 0.0046), verts=bm_clamp_body.verts)
    bmesh.ops.translate(bm_clamp_body, vec=(0.0, 0.0008, 0.0), verts=bm_clamp_body.verts)
    link_mesh("LockClamp_Body", bm_clamp_body, mat_clamp_body, parent=lock_clamp, smooth=False, auto_bevel=0.00025, bevel_segments=2)

    bm_clamp_pad = bmesh.new()
    bmesh.ops.create_cube(bm_clamp_pad, size=1.0)
    bmesh.ops.scale(bm_clamp_pad, vec=(0.0034, 0.0038, 0.0034), verts=bm_clamp_pad.verts)
    bmesh.ops.translate(bm_clamp_pad, vec=(0.0, -0.0018, 0.0002), verts=bm_clamp_pad.verts)
    link_mesh("LockClamp_Pad", bm_clamp_pad, mat_clamp_pad, parent=lock_clamp, smooth=False, auto_bevel=0.0002, bevel_segments=2)

    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            obj.data.calc_loop_triangles()
            total_tris += len(obj.data.loop_triangles)
    print(f"MOTOR_TRIANGLES: {total_tris}")
    print("MOTOR_OBJECTS:", [o.name for o in bpy.data.objects])

    return housing_front_root


def export_glb(out_path):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=False,
        export_apply=True,
        export_materials="EXPORT",
        export_normals=True,
        export_tangents=False,
        export_texcoords=False,
    )
    size_bytes = os.path.getsize(out_path)
    print(f"GLB_EXPORTED: {out_path} ({size_bytes / 1024:.1f} KB)")


def render_preview(preview_path, housing_front_root):
    os.makedirs(os.path.dirname(preview_path), exist_ok=True)
    # Hide Housing_Front & Housing_Full in preview so we inspect the Phase 4 capped cutaway
    for obj in bpy.data.objects:
        if obj == housing_front_root or obj.parent == housing_front_root or obj.name == "Housing_Full" or (obj.parent and obj.parent.name == "Housing_Full"):
            obj.hide_render = True

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 768
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.016, 0.020, 0.026, 1.0)
    bg.inputs["Strength"].default_value = 0.65

    def add_area_light(name, loc, target, energy, size, color):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        scene.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    add_area_light("KeyLight", (0.085, 0.065, 0.105), (0, 0, 0.005), 1.4, 0.09, (1.0, 0.98, 0.95))
    add_area_light("FillLight", (-0.090, -0.040, 0.075), (0, 0, 0.005), 0.55, 0.10, (0.80, 0.88, 1.0))
    add_area_light("RimLight", (-0.040, 0.080, -0.075), (0, 0, 0.0), 1.1, 0.08, (0.92, 0.95, 1.0))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 58.0
    cam_data.clip_start = 0.001
    cam_data.clip_end = 10.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.105, 0.052, 0.145)
    direction = Vector((0.0, 0.0, 0.002)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    scene.render.filepath = preview_path
    bpy.ops.render.render(write_still=True)
    print(f"PREVIEW_RENDERED: {preview_path}")


def main():
    out_path, preview_path = parse_args()
    housing_front_root = build_motor()
    export_glb(out_path)
    if preview_path:
        render_preview(preview_path, housing_front_root)


if __name__ == "__main__":
    main()
