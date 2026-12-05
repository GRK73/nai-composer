# Run with Blender 5.2 and MPFB 2.0.18 installed in user_default.
# blender --background --offline-mode --python this_file.py -- <pose archive folder> <output folder>

import addon_utils
import bpy
import json
import pathlib
import sys
import zipfile
work = pathlib.Path(sys.argv[sys.argv.index("--") + 1]).resolve()
addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)
addon_utils.enable("io_anim_bvh", default_set=False)
from bl_ext.user_default.mpfb.services import HumanService, TargetService, AnimationService

RIG_MAP = {
    "root":"hips", "spine05":"spine", "spine03":"chest", "spine02":"upperChest",
    "neck01":"neck", "head":"head",
    **{source + "." + side: prefix + target
       for side,prefix in [("L","left"),("R","right")]
       for source,target in [
          ("clavicle","Shoulder"), ("upperarm01","UpperArm"), ("lowerarm01","LowerArm"),
          ("wrist","Hand"), ("upperleg01","UpperLeg"), ("lowerleg01","LowerLeg"),
          ("foot","Foot"), ("toe1-1","Toes"), ("eye","Eye"),
       ]}
}
POSES = {
    "standing": ("system-poses.zip", "standing02", "서기", ["standing"]),
    "sitting": ("system-poses.zip", "sit01", "앉기", ["sitting"]),
    "running": ("system-poses.zip", "run01", "달리기", ["running"]),
    "arms-akimbo": ("poses03.zip", "drednicolson_arms_akimbo", "양손 허리", ["standing", "hand on own hip"]),
    "salute": ("poses03.zip", "callharvey3d_salute", "경례", ["standing", "salute"]),
}

def wipe():
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)

def create(gender):
    macro = TargetService.get_default_macro_info_dict()
    macro["gender"] = 1.0 if gender == "male" else 0.0
    obj = HumanService.create_human(macro_detail_dict=macro)
    arm = HumanService.add_builtin_rig(obj, "default")
    obj.name = "Mannequin"
    arm.name = "Humanoid"
    bpy.context.view_layer.objects.active = obj
    if obj.data.shape_keys:
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    bpy.ops.object.modifier_apply(modifier="Hide helpers")
    obj.data.materials.clear()
    material = bpy.data.materials.get("Matte gray") or bpy.data.materials.new("Matte gray")
    material.diffuse_color = (0.46, 0.48, 0.51, 1)
    material.roughness = 0.85
    obj.data.materials.append(material)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj, arm

def rotation_delta(name, arm, rest_before, pose_after, rest_after):
    bone = arm.data.bones[name]
    wanted = pose_after[name] @ rest_after[name].inverted() @ rest_before[name]
    if bone.parent:
        parent = bone.parent.name
        parent_wanted = pose_after[parent] @ rest_after[parent].inverted() @ rest_before[parent]
        local = parent_wanted.inverted() @ wanted
        bind = rest_before[parent].inverted() @ rest_before[name]
    else:
        local = wanted
        bind = rest_before[name]
    q = (bind.to_quaternion().inverted() @ local.to_quaternion()).normalized()
    return [round(v, 8) for v in (q.x, q.y, q.z, q.w)]

def gltf_json(path):
    with path.open("rb") as f:
        f.read(12)
        length = int.from_bytes(f.read(4), "little")
        f.read(4)
        return json.loads(f.read(length))

def rig_from_glb(path, height):
    data = gltf_json(path)
    nodes = data["nodes"]
    parent = { child: index for index,node in enumerate(nodes) for child in node.get("children", []) }
    skin = data["skins"][0]
    needed = set(skin["joints"])
    for index in tuple(needed):
        while index in parent:
            index = parent[index]
            needed.add(index)
    names = {index: nodes[index].get("name", "node-"+str(index)) for index in needed}
    root = data["scenes"][data.get("scene", 0)]["nodes"]
    output = []
    def read(index):
        if index not in needed: return
        node = nodes[index]
        if "matrix" in node: raise ValueError(f"Matrix node {node['name']}")
        output.append({
            "name": names[index], "parent": names.get(parent.get(index)),
            "position": node.get("translation", [0,0,0]),
            "rotation": node.get("rotation", [0,0,0,1]),
        })
        for child in node.get("children",[]): read(child)
    for index in root: read(index)
    return {"height": height, "bones": output}

def get_pose(pose_id, file, gender):
    wipe()
    obj, arm = create(gender)
    before = {bone.name: bone.matrix_local.copy() for bone in arm.data.bones}
    AnimationService.import_bvh_file_as_pose(arm, str(file))
    bpy.context.view_layer.update()
    rest = {bone.name: bone.matrix_local.copy() for bone in arm.data.bones}
    pose = {bone.name: bone.matrix.copy() for bone in arm.pose.bones}
    rotations = {RIG_MAP.get(name, name): rotation_delta(name, arm, before, pose, rest) for name in before}
    rotations = {name:q for name,q in rotations.items() if sum(abs(v) for v in q[:3]) > 0.001}
    mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    low = min((mesh.matrix_world @ vertex.co).z for vertex in mesh.data.vertices)
    return {"rotations": rotations, "floorOffset": round(-low, 6)}

if __name__ == "__main__":
    output = pathlib.Path(sys.argv[sys.argv.index("--") + 2]).resolve()
    output.mkdir(parents=True, exist_ok=True)
    rigs = {}
    presets = {}
    for gender in ["female","male"]:
        wipe()
        obj, arm = create(gender)
        height = max((obj.matrix_world @ v.co).z for v in obj.data.vertices) - min((obj.matrix_world @ v.co).z for v in obj.data.vertices)
        for name, target in RIG_MAP.items():
            arm.data.bones[name].name = target
        path = output / f"{gender}.glb"
        bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_animations=False, export_materials="EXPORT", export_yup=True)
        rigs[gender] = rig_from_glb(path, height)
        for pose_id, (archive, filename, label, tags) in POSES.items():
            with zipfile.ZipFile(work / archive) as zip:
                file = work / f"{filename}.bvh"
                file.write_bytes(zip.read(f"poses/{filename}/{filename}.bvh"))
            if pose_id not in presets:
                presets[pose_id] = {"id":pose_id,"name":label,"tags":tags,"source":filename,"models":{}}
            presets[pose_id]["models"][gender] = get_pose(pose_id, file, gender)
    (output / "rigs.json").write_text(json.dumps(rigs,separators=(",",":")), encoding="utf8")
    (output / "poses.json").write_text(json.dumps(list(presets.values()),ensure_ascii=False,separators=(",",":")), encoding="utf8")
