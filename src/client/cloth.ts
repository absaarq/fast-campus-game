// Makes the simple character models look less like plastic: rounded shading, and cloth, skin and hair worked out per pixel.
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { NOISE } from "./textures.ts";

export type Stuff = "cloth" | "skin" | "hair";

/** Every triangle has its own corners in these files, which draws hard edges. Joining them rounds the shape. */
export function rounded(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute("normal");
  const out = mergeVertices(g, 1e-5);
  out.computeVertexNormals();
  return out;
}

const DETAIL = /* glsl */ `
  float noise3(vec3 p) { // three flat slices are plenty here
    return (noise2(p.xy + p.z * 0.7) + noise2(p.yz + p.x * 0.6) + noise2(p.zx + p.y * 0.5)) / 3.0;
  }
  vec3 bumped(vec3 n, float height) {
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    vec3 r1 = cross(py, n), r2 = cross(n, px);
    float det = dot(px, r1);
    return normalize(abs(det) * n - sign(det) * (dFdx(height) * r1 + dFdy(height) * r2));
  }`;
/** height is in metres: folds and weave for cloth, strands for hair, next to nothing for skin. */
const LOOK: Record<Stuff, { height: string; tone: string; rim: string }> = {
  cloth: {
    height: "(noise3(vRest * vec3(16.0, 7.0, 16.0)) * 0.016 + noise3(vRest * vec3(48.0, 26.0, 48.0)) * 0.0035)",
    tone: "0.86 + 0.24 * noise3(vRest * 22.0) + 0.10 * near * (sin(vRest.y * 1900.0) * sin((vRest.x + vRest.z) * 1900.0))",
    rim: "vec3(0.30)",
  },
  skin: { height: "noise3(vRest * 260.0) * 0.0004", tone: "0.95 + 0.10 * noise3(vRest * 34.0)", rim: "vec3(0.42, 0.13, 0.08)" },
  hair: {
    height: "noise2(vec2(atan(vRest.x, vRest.z + 0.02) * 26.0, vRest.y * 9.0)) * 0.006",
    tone: "0.6 + 0.8 * noise2(vec2(atan(vRest.x, vRest.z + 0.02) * 40.0, vRest.y * 7.0))",
    rim: "vec3(0.35, 0.28, 0.22)",
  },
};

/** metres: how long one unit of the model file is. */
export function stuff(kind: Stuff, metres: number, color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: { cloth: 0.92, skin: 0.58, hair: 0.5 }[kind] });
  const { height, tone, rim } = LOOK[kind];
  mat.onBeforeCompile = (s) => {
    s.uniforms.uMetres = { value: metres };
    s.vertexShader = `uniform float uMetres; varying vec3 vRest;\n${s.vertexShader}`.replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position * uMetres;");
    s.fragmentShader = `varying vec3 vRest;\n${s.fragmentShader}`
      .replace("#include <normal_pars_fragment>", `#include <normal_pars_fragment>\n${NOISE}${DETAIL}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        float near = smoothstep(3.0, 1.0, length(vViewPosition)); // the weave would only shimmer from further away
        diffuseColor.rgb *= ${tone};`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\nnormal = bumped(normal, ${height});`)
      // Fibres, and light passing through skin, catch the sky at the edges of the body.
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= 1.0 + ${rim} * 3.0 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);`);
  };
  mat.customProgramCacheKey = () => `stuff/${kind}`;
  return mat;
}
