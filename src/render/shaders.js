import * as THREE from 'three';

const LIGHT_MAPS = THREE.ShaderChunk.lights_fragment_maps;
const INCLUDE_LIGHT_MAPS = '#include <lights_fragment_maps>';
const ENV_DIFFUSE = 'iblIrradiance += getIBLIrradiance( geometryNormal );';
const ENV_SPECULAR = 'radiance += iblRadiance;';

function patch(material, key, onBeforeCompile) {
  material.onBeforeCompile = onBeforeCompile;
  material.customProgramCacheKey = () => key;
  return material;
}

export const withLightmap = (material) =>
  patch(material, 'lightmap', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      INCLUDE_LIGHT_MAPS,
      LIGHT_MAPS.replace(ENV_DIFFUSE, '').replace(
        ENV_SPECULAR,
        'radiance += iblRadiance * clamp(dot(lightMapIrradiance, vec3(0.33)) * 3.2, 0.04, 1.2);',
      ),
    );
  });

export function withVertexOcclusion(material) {
  material.vertexColors = true;
  return patch(material, 'occlusion', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      INCLUDE_LIGHT_MAPS,
      `float occlusion = smoothstep(0.02, 0.62, vColor.r);\n${LIGHT_MAPS.replace(
        ENV_SPECULAR,
        'radiance += iblRadiance * occlusion;',
      ).replace(/clearcoatRadiance \+= ([^;]+);/, 'clearcoatRadiance += $1 * occlusion;')}`,
    );
  });
}

export const cabinLight = { value: 1 };

export function withVertexLight(material) {
  material.vertexColors = true;
  return patch(material, 'vertex-light', (shader) => {
    shader.uniforms.cabinLight = cabinLight;
    shader.fragmentShader = `uniform float cabinLight;\n${shader.fragmentShader
      .replace('#include <color_fragment>', '')
      .replace(
        INCLUDE_LIGHT_MAPS,
        `vec3 bakedIrradiance = vColor.rgb * vColor.rgb * cabinLight;
        irradiance += bakedIrradiance;
        ${LIGHT_MAPS.replace(ENV_DIFFUSE, '').replace(
          ENV_SPECULAR,
          'radiance += iblRadiance * clamp(dot(bakedIrradiance, vec3(0.33)) * 5.0, 0.02, 1.0);',
        )}`,
      )}`;
  });
}

export const reflection = {
  texture: { value: null },
  matrix: { value: new THREE.Matrix4() },
  enabled: { value: false },
  width: { value: 1 },
};

export const withPlanarReflection = (material) =>
  patch(material, 'planar-reflection', (shader) => {
    Object.assign(shader.uniforms, {
      reflectionMap: reflection.texture,
      reflectionMatrix: reflection.matrix,
      reflectionEnabled: reflection.enabled,
      reflectionWidth: reflection.width,
    });
    shader.vertexShader = `
      uniform mat4 reflectionMatrix;
      varying vec4 vReflection;
      varying vec3 vFloorPosition;
      ${shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 floorPosition = modelMatrix * vec4(transformed, 1.0);
        vFloorPosition = floorPosition.xyz;
        vReflection = reflectionMatrix * floorPosition;`,
      )}`;
    shader.fragmentShader = `
      uniform sampler2D reflectionMap;
      uniform bool reflectionEnabled;
      uniform float reflectionWidth;
      varying vec4 vReflection;
      varying vec3 vFloorPosition;

      vec3 sampleReflection(vec3 normal, float roughness) {
        vec2 uv = vReflection.xy / vReflection.w + normal.xz * vec2(0.09, 0.05);
        float blur = roughness * roughness * 0.42 / (0.35 + distance(cameraPosition, vFloorPosition) * 0.1);
        float lod = clamp(log2(blur * reflectionWidth * 0.16), 0.0, 5.0);
        float interleavedGradientNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 sum = vec3(0.0);
        float total = 0.0;
        for (int i = 0; i < 12; i++) {
          float t = (float(i) + 0.5) / 12.0;
          float angle = 6.2832 * interleavedGradientNoise + float(i) * 2.39996;
          vec2 offset = vec2(cos(angle), sin(angle) * 2.3) * sqrt(t) * blur * 0.5;
          float weight = exp(-1.6 * t);
          sum += min(textureLod(reflectionMap, uv + offset, lod).rgb, vec3(9.0)) * weight;
          total += weight;
        }
        return sum / total;
      }
      ${shader.fragmentShader.replace(
        INCLUDE_LIGHT_MAPS,
        LIGHT_MAPS.replace(ENV_DIFFUSE, '').replace(
          ENV_SPECULAR,
          `radiance += reflectionEnabled
            ? sampleReflection(inverseTransformDirection(geometryNormal, viewMatrix), material.roughness)
            : iblRadiance * clamp(dot(lightMapIrradiance, vec3(0.33)) * 3.0, 0.1, 1.0);`,
        ),
      )}`;
  });

export const withTailGlow = (material) =>
  patch(material, 'tail-glow', (shader) => {
    shader.vertexShader = `
      attribute float glowHeight;
      varying float vGlowHeight;
      ${shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGlowHeight = glowHeight;',
      )}`;
    shader.fragmentShader = `
      varying float vGlowHeight;
      ${shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance *= mix(0.16, 1.0, pow(clamp(vGlowHeight, 0.0, 1.0), 1.3));',
      )}`;
  });
