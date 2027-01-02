import { describe, expect, it } from 'vitest';

const REQUIRED_NODES = [
  'Rotor',
  'Magnet_N1',
  'Magnet_S1',
  'Magnet_N2',
  'Magnet_S2',
  'IndexMark',
  'Stator',
  'Coil_A1',
  'Coil_B1',
  'Coil_C1',
  'Coil_A2',
  'Coil_B2',
  'Coil_C2',
  'Housing',
  'Housing_Full',
  'Housing_Cutaway',
  'Housing_Cutaway_Caps',
  'Housing_Front',
  'LockClamp',
] as const;

describe('motor.glb asset', () => {
  it('exists, stays under 3 MB, and exposes all required named glTF nodes', async () => {
    const fsMod = (await import(/* @vite-ignore */ 'node:' + 'fs')) as {
      readFileSync(path: URL): Uint8Array;
    };
    const glbUrl = new URL('../public/models/motor.glb', import.meta.url);
    const bytes = fsMod.readFileSync(glbUrl);

    expect(bytes.byteLength).toBeGreaterThan(10_000);
    expect(bytes.byteLength).toBeLessThan(3 * 1024 * 1024);

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // glTF 2.0 binary header: magic 'glTF' (0x46546C67), version 2
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(4, true)).toBe(2);

    // Chunk 0 must be JSON (0x4E4F534A)
    const jsonChunkLen = view.getUint32(12, true);
    expect(view.getUint32(16, true)).toBe(0x4e4f534a);

    const jsonText = new TextDecoder().decode(bytes.subarray(20, 20 + jsonChunkLen));
    const gltfJson = JSON.parse(jsonText) as { nodes?: { name?: string }[] };
    const nodeNames = new Set((gltfJson.nodes ?? []).map((n) => n.name).filter(Boolean));

    for (const required of REQUIRED_NODES) {
      expect(nodeNames.has(required), `Missing glTF node: ${required}`).toBe(true);
    }
  });
});
