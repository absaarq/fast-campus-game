// Window glass: you see a room behind it that is not really there, and the sky reflected in front of it.
// The room is worked out per pixel from where you stand, so it shifts as you walk past and costs no extra drawing.
import * as THREE from "three";
import { NOISE } from "./textures.ts";

/** lamps: how bright the room behind is. 0 is a room with its lights off. Both are shared with the day and night switch. */
export function windowGlass(lamps: { value: number }, daylight: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: "#10161c", roughness: 0.05, metalness: 0, envMapIntensity: 1.5 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLamps: lamps, uSkyIn: daylight });
    s.vertexShader = `varying vec3 vRay; varying vec2 vPane, vHalf; varying float vSeed;\n${s.vertexShader}`.replace("#include <begin_vertex>", /* glsl */ `
      #include <begin_vertex>
      {
        // The pane's own axes: x along the wall, y up, z into the room. Panes stand in the world, so only the instance moves them.
        vec3 size = vec3(length(instanceMatrix[0]), length(instanceMatrix[1]), length(instanceMatrix[2]));
        mat3 axes = mat3(instanceMatrix[0].xyz / size.x, instanceMatrix[1].xyz / size.y, instanceMatrix[2].xyz / size.z);
        vRay = ((instanceMatrix * vec4(position, 1.0)).xyz - cameraPosition) * axes;
        vPane = position.xy * size.xy;
        vHalf = size.xy * 0.5;
        vSeed = fract(sin(dot(floor(instanceMatrix[3].xyz * 2.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      }`);
    s.fragmentShader = `uniform float uLamps, uSkyIn; varying vec3 vRay; varying vec2 vPane, vHalf; varying float vSeed;\n${NOISE}
      vec3 roomBehind() {
        vec3 d = normalize(vRay);
        d.z = max(d.z, 0.02);
        vec3 p = vec3(vPane, 0.0);
        vec3 lo = vec3(-2.6, -max(1.5, vHalf.y + 0.4), 0.0), hi = vec3(2.6, max(1.5, vHalf.y + 0.3), 4.5 + vSeed * 2.0);
        vec3 t = (mix(lo, hi, step(0.0, d)) - p) / (d + vec3(equal(d, vec3(0.0))) * 1e-4);
        float far = min(t.x, min(t.y, t.z));
        vec3 q = p + d * far;
        vec3 wall = mix(vec3(0.80, 0.74, 0.60), vec3(0.62, 0.70, 0.74), step(0.6, vSeed));
        vec3 c = wall * (q.y < lo.y + 1.0 ? 0.6 : 1.0);
        float shine = 0.0;
        if (far == t.y) {
          c = d.y > 0.0 ? vec3(0.85) : vec3(0.50, 0.46, 0.40);
          vec2 lamp = abs(fract(q.xz / 2.2) - 0.5);
          shine = d.y > 0.0 ? step(max(lamp.x, lamp.y * 0.5), 0.12) : 0.0;
        } else if (far == t.z) {
          vec2 board = abs(q.xy - vec2(vSeed * 2.0 - 1.0, 0.15));
          if (board.x < 1.2 && board.y < 0.55) c = vSeed > 0.45 ? vec3(0.88) : vec3(0.10, 0.28, 0.19);
        }
        // Rows of desks, as a dark band at desk height.
        if (d.y < 0.0 || far == t.z) c *= mix(1.0, 0.45, smoothstep(lo.y + 0.95, lo.y + 0.75, q.y));
        float sky = 0.42 * exp(-q.z * 0.42) + 0.035;
        vec3 light = vec3(0.80, 0.92, 1.0) * sky * uSkyIn + vec3(1.0, 0.80, 0.52) * uLamps * (0.75 + shine * 4.0);
        // Some windows have a blind pulled part of the way down.
        float drop = fract(vSeed * 7.31);
        if (drop > 0.62) {
          float edge = vHalf.y - (drop - 0.5) * 3.0 * vHalf.y;
          if (vPane.y > edge) {
            float slat = 0.82 + 0.18 * smoothstep(0.0, 0.5, fract(vPane.y * 18.0));
            return vec3(0.78, 0.74, 0.66) * slat * (0.34 * uSkyIn + uLamps * 0.8);
          }
        }
        return c * light;
      }
      ${s.fragmentShader}`
      .replace("#include <normal_fragment_maps>", /* glsl */ `
        #include <normal_fragment_maps>
        // No two panes sit perfectly flat, so each one catches the sky a little differently.
        normal = normalize(normal + (viewMatrix * vec4(vSeed - 0.5, fract(vSeed * 9.7) - 0.5, fract(vSeed * 5.3) - 0.5, 0.0)).xyz * 0.05);`)
      .replace("#include <lights_physical_fragment>", /* glsl */ `
        #include <lights_physical_fragment>
        {
          vec3 seen = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
          // Trees and rooftops across the way hide the lower part of the reflected sky.
          float a = atan(seen.z, seen.x);
          float line = 0.05 + 0.10 * noise2(vec2(a * 9.0, 1.0)) + 0.05 * noise2(vec2(a * 31.0, 5.0));
          float open = mix(0.22, 1.0, smoothstep(line - 0.015, line + 0.015, seen.y));
          material.diffuseColor = material.diffuseContribution = vec3(0.0);
          material.specularColor = material.specularColorBlended = vec3(0.15, 0.17, 0.18) * open;
          material.specularF90 = open;
          totalEmissiveRadiance += roomBehind() * (1.0 - pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0));
        }`);
  };
  mat.customProgramCacheKey = () => "glass";
  return mat;
}
