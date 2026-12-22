// 辺を「種別 × 細線／太線」の LineSegments2 に束ねる。
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { patchLineShader, EDGE_ALPHA_MIN } from './edge_style.js';
import { writeSegment } from './physics_freeze.js';
import { patchBrokenShader } from './broken_edges.js';

/** 断絶の辺（#25）用のシェーダに差し替える。brokenStatic.value = 1 で静的な破線 */
export function applyBrokenShader(material, reduced) {
  Object.assign(material, patchBrokenShader(material.vertexShader, material.fragmentShader));
  material.uniforms.brokenStatic = { value: reduced ? 1 : 0 };
  material.needsUpdate = true;
}

class EdgeBatchMaterial extends LineMaterial {
  constructor(params, broken) {
    super(params);
    if (broken) applyBrokenShader(this, broken.reduced);
    Object.assign(this, patchLineShader(this.vertexShader, this.fragmentShader));
    this.needsUpdate = true;
  }
}

/**
 * 1種別分のバッチ。位置と距離のバッファは細線・太線で共有する。
 * broken: { reduced } を渡すと断絶の辺のバッチになり、種別の破線の代わりに断絶の表現を使う。
 */
export function createEdgeBatch({ count, style, widths, resolution, broken = null }) {
  const dash = broken ? null : style.dash;
  const first = new LineSegmentsGeometry();
  first.setPositions(new Float32Array(count * 6));
  const posBuf = first.attributes.instanceStart.data;
  const distBuf = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 2), 2, 1);
  const distStart = new THREE.InterleavedBufferAttribute(distBuf, 1, 0);
  const distEnd = new THREE.InterleavedBufferAttribute(distBuf, 1, 1);

  const layers = ['base', 'emphasis'].map((name, i) => {
    const geo = i === 0 ? first : new LineSegmentsGeometry();
    geo.setAttribute('instanceStart', first.attributes.instanceStart);
    geo.setAttribute('instanceEnd', first.attributes.instanceEnd);
    geo.setAttribute('instanceDistanceStart', distStart);
    geo.setAttribute('instanceDistanceEnd', distEnd);
    const alpha = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    geo.setAttribute('instanceAlpha', alpha);
    const mat = new EdgeBatchMaterial({
      color: style.color,
      linewidth: name === 'base' ? (style.width ?? widths.base) : widths.emphasis,
      transparent: true,
      depthWrite: false,
      fog: true,
      dashed: Boolean(dash),
      dashSize: dash?.[0] ?? 1,
      gapSize: dash?.[1] ?? 1,
      resolution,
    }, broken);
    const mesh = new LineSegments2(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    return { name, mesh, mat, alpha, opaque: 0, changed: false };
  });

  return {
    layers,
    posDirty: false,
    distDirty: false,
    setReduced(reduced) {
      if (!broken) return;
      for (const layer of layers) layer.mat.uniforms.brokenStatic.value = reduced ? 1 : 0;
    },
    write(slot, a, b) {
      const { posChanged, distChanged } = writeSegment(
        posBuf.array.subarray(slot * 6, slot * 6 + 6),
        dash ? distBuf.array.subarray(slot * 2, slot * 2 + 2) : null, a, b);
      this.posDirty ||= posChanged;
      this.distDirty ||= distChanged;
    },
    /** 書き換えた座標を転送対象にする。戻り値は転送の有無 */
    flushPositions() {
      const res = { pos: this.posDirty, dist: this.distDirty };
      if (res.pos) posBuf.needsUpdate = true;
      if (res.dist) distBuf.needsUpdate = true;
      this.posDirty = this.distDirty = false;
      return res;
    },
    setAlpha(slot, values) {
      for (const layer of layers) {
        const v = Math.fround(values[layer.name]);
        const old = layer.alpha.array[slot];
        if (v === old) continue;
        layer.opaque += (v >= EDGE_ALPHA_MIN) - (old >= EDGE_ALPHA_MIN);
        layer.alpha.array[slot] = v;
        layer.changed = true;
      }
    },
    flushAlphas() {
      for (const layer of layers) {
        if (layer.changed) layer.alpha.needsUpdate = true;
        layer.changed = false;
        layer.mesh.visible = layer.opaque > 0;
      }
    },
  };
}
