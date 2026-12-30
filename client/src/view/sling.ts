import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 木製 Y 型彈弓。原點在分叉處,握把朝 -Y,兩端叉尖在 (±TIP_X, TIP_Y, 0)。第一人稱與角色共用同一造型。 */
export const TIP_X = 0.036, TIP_Y = 0.062;
export function slingGeometry(scale: number, seg = 12): { wood: THREE.BufferGeometry; wrap: THREE.BufferGeometry } {
  const wood: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.0088, 0.0098, 0.1, seg).translate(0, -0.048, 0), new THREE.SphereGeometry(0.0098, seg, 6).translate(0, -0.098, 0), new THREE.SphereGeometry(0.0108, seg, 8)], wrap: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.004, 0), new THREE.Vector3(s * 0.016, 0.009, 0), new THREE.Vector3(s * 0.031, 0.028, 0), new THREE.Vector3(s * TIP_X, 0.05, 0), new THREE.Vector3(s * TIP_X, TIP_Y + 0.009, 0)]);
    wood.push(new THREE.TubeGeometry(c, 14, 0.0072, seg), new THREE.SphereGeometry(0.0082, seg, 8).translate(s * TIP_X, TIP_Y + 0.009, 0)); wrap.push(new THREE.CylinderGeometry(0.0082, 0.0082, 0.011, seg).translate(s * TIP_X, TIP_Y - 0.012, 0));
  }
  wrap.push(new THREE.CylinderGeometry(0.0099, 0.0101, 0.012, seg).translate(0, -0.017, 0));
  const m = (l: THREE.BufferGeometry[]) => mergeGeometries(l.map((g) => (g.index ? g.toNonIndexed() : g)))!.scale(scale, scale, scale);
  return { wood: m(wood), wrap: m(wrap) };
}
