"""Prepares web/boombox.glb from the Meshy model: splits the six transport keys off as their own
nodes (key0 … key5, left to right) so the web page can press them, the two speaker cones (cone0 left,
cone1 right, each with its node at the cone centre) so they can move with the sound, and shrinks
the textures.
usage: python boombox-split.py meshy.glb ../web/boombox.glb   (needs trimesh, numpy, pillow, pygltflib)"""
import io
import sys

import numpy as np
import trimesh
from PIL import Image
from pygltflib import GLTF2

KEY_X = [-0.314, -0.187, -0.062, 0.063, 0.189, 0.314]  # key centres in model units
KEY_HALF = 0.06
CONES = [(-0.61, -0.191), (0.609, -0.191)]  # speaker centres (x, y) on the front
CONE_R = 0.215  # dust cap and black cone, not the white surround
TEX = 1024

src, dst = sys.argv[1], sys.argv[2]
mesh = trimesh.load(src).to_geometry()
V, F = mesh.vertices, mesh.faces
fv = V[F]  # (faces, 3, 3)
ymin, ymax = fv[:, :, 1].min(1), fv[:, :, 1].max(1)
cx, cz = fv[:, :, 0].mean(1), fv[:, :, 2].mean(1)
xmin, xmax = fv[:, :, 0].min(1), fv[:, :, 0].max(1)
on_top = (ymin > 0.375) & (ymax < 0.5) & (np.abs(cz) < 0.165)  # not the rim around the key well
which = np.full(len(F), -1)
for i, x in enumerate(KEY_X):
    which[on_top & (xmin > x - KEY_HALF) & (xmax < x + KEY_HALF)] = i
cone = np.full(len(F), -1)
for i, (x, y) in enumerate(CONES):
    r = np.hypot(fv[:, :, 0] - x, fv[:, :, 1] - y).max(1)
    cone[(which < 0) & (r < CONE_R) & (cz > 0)] = i

mat = mesh.visual.material
for attr in ("baseColorTexture", "metallicRoughnessTexture", "normalTexture"):
    img = getattr(mat, attr, None)
    if img is not None:
        setattr(mat, attr, img.convert("RGB").resize((TEX, TEX), Image.LANCZOS))

scene = trimesh.Scene()
scene.add_geometry(mesh.submesh([np.where((which < 0) & (cone < 0))[0]], append=True), node_name="body", geom_name="body")
for i in range(len(KEY_X)):
    idx = np.where(which == i)[0]
    print(f"key{i}: {len(idx)} faces")
    scene.add_geometry(mesh.submesh([idx], append=True), node_name=f"key{i}", geom_name=f"key{i}")
for i, (x, y) in enumerate(CONES):
    idx = np.where(cone == i)[0]
    print(f"cone{i}: {len(idx)} faces")
    g = mesh.submesh([idx], append=True)
    g.apply_translation((-x, -y, 0))
    T = np.eye(4)
    T[:3, 3] = (x, y, 0)
    scene.add_geometry(g, node_name=f"cone{i}", geom_name=f"cone{i}", transform=T)
scene.export(dst)


def jpeg_textures(path):
    """trimesh writes PNG textures; re-encode them as JPEG and rebuild the binary chunk."""
    g = GLTF2().load(path)
    blob = g.binary_blob()
    images = {im.bufferView: im for im in g.images}
    out = bytearray()
    for i, bv in enumerate(g.bufferViews):
        data = blob[bv.byteOffset or 0:(bv.byteOffset or 0) + bv.byteLength]
        if i in images:
            buf = io.BytesIO()
            Image.open(io.BytesIO(data)).convert("RGB").save(buf, "JPEG", quality=85)
            data = buf.getvalue()
            images[i].mimeType = "image/jpeg"
        while len(out) % 4:
            out.append(0)
        bv.byteOffset, bv.byteLength = len(out), len(data)
        out += data
    g.buffers[0].byteLength = len(out)
    g.set_binary_blob(bytes(out))
    g.save_binary(path)


jpeg_textures(dst)
