"""
Reproducible Blender 4.2 LTS procedural build script for the MotorLab 3D
Maxon EC-4pole 30 (#305013) schematic BLDC motor model.

Run from the repository root:
    blender -b -P assets-src/blender/build_motor.py

Exports:
    public/models/motor.glb

Optionally renders a Cycles studio preview when --render-preview <path> is passed
after '--':
    blender -b -P assets-src/blender/build_motor.py -- --render-preview /workspace/motorlab-shots/blender-preview.png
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


def make_material(name, base_color, metallic=0.0, roughness=0.4, coat=0.0, emission=(0, 0, 0), emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    # Keep coat at 0 so glTF exports clean MeshStandardMaterial (no KHR_materials_clearcoat overhead)
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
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


def link_mesh(name, bm, mat, parent=None, smooth=True, auto_bevel=0.0, bevel_segments=2):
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

    return obj


def add_lathe_profile(bm, profile_rz, segments=48, close_loop=True):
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


def build_arc_prism(r_in, r_out, angle_center, angle_span, z0, z1, arc_segs=20):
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

    # End caps
    bm.faces.new((bot_in[0], bot_out[0], top_out[0], top_in[0]))
    bm.faces.new((bot_out[-1], bot_in[-1], top_in[-1], top_out[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_stator_lamination_slice(bm, z0, z1, r_outer=0.0136, r_yoke_in=0.0116, r_bore=0.0085, n_teeth=6):
    """Add one laminated silicon-steel stator slice with 6 T-shaped teeth at k*60 deg."""
    # Outer ring (48 segments)
    segs = 48
    r_inner = r_yoke_in
    bo, bi, to, ti = [], [], [], []
    for s in range(segs):
        a = (2.0 * math.pi * s) / segs
        ca, sa = math.cos(a), math.sin(a)
        bo.append(bm.verts.new((r_outer * ca, r_outer * sa, z0)))
        bi.append(bm.verts.new((r_inner * ca, r_inner * sa, z0)))
        to.append(bm.verts.new((r_outer * ca, r_outer * sa, z1)))
        ti.append(bm.verts.new((r_inner * ca, r_inner * sa, z1)))

    for s in range(segs):
        s2 = (s + 1) % segs
        bm.faces.new((bo[s], bo[s2], to[s2], to[s]))
        bm.faces.new((bi[s2], bi[s], ti[s], ti[s2]))
        bm.faces.new((ti[s], to[s], to[s2], ti[s2]))
        bm.faces.new((bo[s], bi[s], bi[s2], bo[s2]))

    # 6 inward-pointing T-teeth at k*60 deg
    tooth_half_w = 0.00145
    shoe_half_w = 0.00315
    shoe_r_back = r_bore + 0.00095

    for k in range(n_teeth):
        ang = math.radians(k * 60.0)
        rot = Matrix.Rotation(ang, 4, "Z")

        # Tooth neck (from yoke inward to pole shoe)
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

        # Curved pole shoe tip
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


def build_wound_coil_bm(angle_rad, r_start=0.00955, r_end=0.01145, half_y=0.0018, half_z=0.0096):
    """
    Build realistic multi-turn wound copper wire geometry wrapped around a stator tooth
    at angle_rad. Uses rounded rectangular loops stacked radially along the tooth neck.
    """
    bm = bmesh.new()
    rot = Matrix.Rotation(angle_rad, 4, "Z")

    wire_r = 0.00033
    tube_segs = 6
    # 2 concentric winding layers × 3 radial stacks along tooth neck = 6 dense loops per coil
    # (visually reads as real enameled magnet-wire windings while keeping polycount crisp & web-friendly)
    layers = [
        (half_y + wire_r * 1.1, half_z + wire_r * 1.1),
        (half_y + wire_r * 3.0, half_z + wire_r * 2.8),
    ]
    n_radial = 3
    corner_r = 0.0011

    def rounded_rect_loop(hy, hz, x_pos, corner_segs=2):
        """Return 3D points of a rounded rectangle in the YZ plane at x=x_pos."""
        pts = []
        corners = [
            (hy - corner_r, hz - corner_r, 0.0, math.pi * 0.5),
            (-(hy - corner_r), hz - corner_r, math.pi * 0.5, math.pi),
            (-(hy - corner_r), -(hz - corner_r), math.pi, math.pi * 1.5),
            (hy - corner_r, -(hz - corner_r), math.pi * 1.5, math.pi * 2.0),
        ]
        for cy, cz, a0, a1 in corners:
            for s in range(corner_segs + 1):
                a = a0 + (a1 - a0) * (s / corner_segs)
                pts.append(Vector((x_pos, cy + corner_r * math.cos(a), cz + corner_r * math.sin(a))))
        return pts

    for layer_idx, (hy, hz) in enumerate(layers):
        for ri in range(n_radial):
            t = (ri + 0.5) / n_radial
            x_pos = r_start + (r_end - r_start) * t + (layer_idx * 0.00018 - 0.00009)
            path = rounded_rect_loop(hy, hz, x_pos, corner_segs=3)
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


def build_motor():
    clear_scene()

    # --- PBR Principled Materials (tuned for studio realism & glTF 2.0 fidelity) ---
    mat_steel = make_material("BrushedSteel", (0.68, 0.71, 0.76), metallic=0.95, roughness=0.22)
    mat_backiron = make_material("RotorBackIron", (0.055, 0.065, 0.080), metallic=0.88, roughness=0.30)
    mat_laminations = make_material("SiliconSteelLaminations", (0.12, 0.14, 0.17), metallic=0.88, roughness=0.36)
    mat_housing = make_material("AnodizedHousing", (0.022, 0.026, 0.034), metallic=0.82, roughness=0.40)
    mat_housing_front = make_material("AnodizedFrontCap", (0.030, 0.036, 0.046), metallic=0.84, roughness=0.34)
    mat_fastener = make_material("StainlessFastener", (0.76, 0.79, 0.83), metallic=0.95, roughness=0.18)
    mat_rubber = make_material("CableGrommet", (0.018, 0.020, 0.024), metallic=0.0, roughness=0.72)

    # Subtle, muted metallic NdFeB magnet materials (linear RGB tuned so they never look pastel or neon)
    mat_mag_n = make_material("MagnetNorth", (0.14, 0.032, 0.034), metallic=0.68, roughness=0.30)
    mat_mag_s = make_material("MagnetSouth", (0.028, 0.065, 0.135), metallic=0.68, roughness=0.30)
    mat_index = make_material("IndexMarkMat", (0.82, 0.86, 0.90), metallic=0.35, roughness=0.22)

    # Lock clamp materials (machined gunmetal + restrained satin brass actuator pad)
    mat_clamp_body = make_material("LockClampBody", (0.045, 0.055, 0.070), metallic=0.88, roughness=0.28)
    mat_clamp_pad = make_material("LockClampBrass", (0.34, 0.21, 0.065), metallic=0.82, roughness=0.30)

    # --- 1. ROTOR (parent Empty at origin, axis +Z) ---
    rotor_root = create_empty("Rotor")

    # Stepped precision 5 mm brushed-steel shaft with chamfered tip & rear journal
    bm_shaft = bmesh.new()
    shaft_profile = [
        (0.0, -0.0175),
        (0.0022, -0.0175),
        (0.0025, -0.0170),
        (0.0025, 0.0120),
        (0.0029, 0.0124),
        (0.0029, 0.0140),
        (0.0025, 0.0144),
        (0.0025, 0.0235),
        (0.0021, 0.0242),
        (0.0, 0.0242),
    ]
    add_lathe_profile(bm_shaft, shaft_profile, segments=40, close_loop=False)
    bmesh.ops.recalc_face_normals(bm_shaft, faces=bm_shaft.faces)
    link_mesh("Rotor_Shaft", bm_shaft, mat_steel, parent=rotor_root, smooth=True)

    # Milled keyway notch on shaft nose (+X side)
    bm_key = bmesh.new()
    bmesh.ops.create_cube(bm_key, size=1.0)
    bmesh.ops.scale(bm_key, vec=(0.0007, 0.0008, 0.0075), verts=bm_key.verts)
    bmesh.ops.translate(bm_key, vec=(0.0023, 0.0, 0.0195), verts=bm_key.verts)
    link_mesh("Rotor_Keyway", bm_key, mat_backiron, parent=rotor_root, smooth=False)

    # Chamfered rotor back-iron hub
    bm_hub = bmesh.new()
    hub_profile = [
        (0.0025, -0.0105),
        (0.0053, -0.0105),
        (0.0056, -0.0100),
        (0.0056, 0.0100),
        (0.0052, 0.0106),
        (0.0040, 0.0106),
        (0.0038, 0.0098),
        (0.0030, 0.0098),
        (0.0028, 0.0106),
        (0.0025, 0.0106),
    ]
    add_lathe_profile(bm_hub, hub_profile, segments=48, close_loop=True)
    bmesh.ops.recalc_face_normals(bm_hub, faces=bm_hub.faces)
    link_mesh("Rotor_BackIron", bm_hub, mat_backiron, parent=rotor_root, smooth=True)

    # 4 stainless balance pins on the recessed rotor face
    bm_pins = bmesh.new()
    for i in range(4):
        a = math.radians(45 + i * 90)
        res = bmesh.ops.create_cone(
            bm_pins,
            cap_ends=True,
            cap_tris=False,
            segments=14,
            radius1=0.00048,
            radius2=0.00048,
            depth=0.0008,
        )
        bmesh.ops.translate(bm_pins, vec=(0.0034 * math.cos(a), 0.0034 * math.sin(a), 0.0101), verts=res["verts"])
    link_mesh("Rotor_BalancePins", bm_pins, mat_fastener, parent=rotor_root, smooth=True)

    # 4 permanent magnet arc segments (2 pole pairs: N1 at 0°, S1 at 90°, N2 at 180°, S2 at 270°)
    magnet_specs = [
        ("Magnet_N1", 0.0, mat_mag_n),
        ("Magnet_S1", 90.0, mat_mag_s),
        ("Magnet_N2", 180.0, mat_mag_n),
        ("Magnet_S2", 270.0, mat_mag_s),
    ]
    for m_name, deg, m_mat in magnet_specs:
        bm_mag = build_arc_prism(
            r_in=0.00565,
            r_out=0.00775,
            angle_center=math.radians(deg),
            angle_span=math.radians(76.0),
            z0=-0.0100,
            z1=0.0100,
            arc_segs=18,
        )
        link_mesh(m_name, bm_mag, m_mat, parent=rotor_root, smooth=True, auto_bevel=0.00018, bevel_segments=2)

    # Crisp radial IndexMark on rotor front face at θ = 0 (+X)
    bm_idx = bmesh.new()
    bmesh.ops.create_cube(bm_idx, size=1.0)
    bmesh.ops.scale(bm_idx, vec=(0.0022, 0.00042, 0.00035), verts=bm_idx.verts)
    bmesh.ops.translate(bm_idx, vec=(0.0046, 0.0, 0.01075), verts=bm_idx.verts)
    link_mesh("IndexMark", bm_idx, mat_index, parent=rotor_root, smooth=False, auto_bevel=0.00005, bevel_segments=1)

    # --- 2. STATOR (laminated core + 6 wound copper coils at k*60°) ---
    stator_root = create_empty("Stator")

    # Laminated silicon-steel core (11 discrete slices with subtle inter-lamination grooves)
    bm_core = bmesh.new()
    n_slices = 8
    stack_z0 = -0.0092
    stack_z1 = 0.0092
    pitch = (stack_z1 - stack_z0) / n_slices
    slice_thick = pitch * 0.84
    for s in range(n_slices):
        sz0 = stack_z0 + s * pitch + (pitch - slice_thick) * 0.5
        sz1 = sz0 + slice_thick
        build_stator_lamination_slice(bm_core, sz0, sz1)
    bmesh.ops.recalc_face_normals(bm_core, faces=bm_core.faces)
    link_mesh("Stator_Core", bm_core, mat_laminations, parent=stator_root, smooth=False)

    # 6 wound copper coils matching blueprint section 3.5: A(0°/180°), B(60°/240°), C(120°/300°)
    coil_specs = [
        ("Coil_A1", 0.0),
        ("Coil_B1", 60.0),
        ("Coil_C1", 120.0),
        ("Coil_A2", 180.0),
        ("Coil_B2", 240.0),
        ("Coil_C2", 300.0),
    ]
    for c_name, deg in coil_specs:
        # Individual copper material per coil so thermal glow (Phase 3) & phase current tint (Phase 5) work cleanly
        c_mat = make_material(
            f"Copper_{c_name}",
            (0.46, 0.17, 0.055),
            metallic=0.92,
            roughness=0.24,
            coat=0.12,
        )
        bm_coil = build_wound_coil_bm(math.radians(deg))
        link_mesh(c_name, bm_coil, c_mat, parent=stator_root, smooth=True)

    # --- 3. HOUSING (anodized can with cooling grooves, front mounting flange, rear cap & cable exit) ---
    housing_root = create_empty("Housing")

    bm_can = bmesh.new()
    can_profile = [
        (0.0040, -0.0172),
        (0.0144, -0.0172),
        (0.0150, -0.0164),
        # Machined outer cooling grooves along the anodized can
        (0.0150, -0.0110),
        (0.0146, -0.0106),
        (0.0146, -0.0094),
        (0.0150, -0.0090),
        (0.0150, -0.0055),
        (0.0146, -0.0051),
        (0.0146, -0.0039),
        (0.0150, -0.0035),
        (0.0150, 0.0005),
        (0.0146, 0.0009),
        (0.0146, 0.0021),
        (0.0150, 0.0025),
        (0.0150, 0.0065),
        (0.0146, 0.0069),
        (0.0146, 0.0081),
        (0.0150, 0.0085),
        # Stepped front mounting flange rim
        (0.0150, 0.0118),
        (0.0164, 0.0124),
        (0.0164, 0.0144),
        (0.0158, 0.0148),
        (0.0138, 0.0148),
        (0.0136, 0.0142),
        (0.0136, -0.0142),
        (0.0040, -0.0142),
    ]
    add_lathe_profile(bm_can, can_profile, segments=48, close_loop=True)
    bmesh.ops.recalc_face_normals(bm_can, faces=bm_can.faces)
    link_mesh("Housing_Can", bm_can, mat_housing, parent=housing_root, smooth=True)

    # 4 front flange M3 countersunk mounting bosses/sockets at 45°, 135°, 225°, 315°
    bm_flange_bolts = bmesh.new()
    for i in range(4):
        a = math.radians(45 + i * 90)
        res = bmesh.ops.create_cone(
            bm_flange_bolts,
            cap_ends=True,
            cap_tris=False,
            segments=16,