import * as THREE from 'three';

const LIGHT_MAPS = THREE.ShaderChunk.lights_fragment_maps;
const INCLUDE_LIGHT_MAPS = '#include <lights_fragment_maps>';
const ENV_DIFFUSE = 'iblIrradiance += getIBLIrradiance( geometryNormal );';
const ENV_SPECULAR = 'radiance += iblRadiance;';

/** 照不到的聚光燈不必算反光，畫面完全相同 */
function skipUnlitSpotLights() {
  const measured = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const start = chunk.indexOf(measured) + measured.length;
  const end = chunk.indexOf('#pragma unroll_loop_end', start);
  const spotLight = chunk.slice(start, end).replace(/(RE_Direct\([^;]+;)/, '$1\n}');
  THREE.ShaderChunk.lights_fragment_begin = `${chunk.slice(0, start)}
    if (directLight.visible) {${spotLight}${chunk.slice(end)}`;
}
skipUnlitSpotLights();

function patch(material, key, edit) {
  const applyEarlierPatches = material.onBeforeCompile;
  const earlierKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    applyEarlierPatches.call(material, shader, renderer);
    edit(shader);
  };
  material.customProgramCacheKey = () => `${earlierKey}/${key}`;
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

/** 髒污貼圖涵蓋的牆面大小（公尺），左右可以一直接下去 */
const GRIME = { width: 8.4, height: 3.15 };

/** 牆、柱、樑的髒污：依世界座標貼，每個地方長得不一樣，越靠地板越髒 */
export const withGrime = (material, texture) =>
  patch(material, 'grime', (shader) => {
    shader.uniforms.grimeMap = { value: texture };
    shader.vertexShader = `
      varying vec3 vGarage;
      varying vec3 vFacing;
      ${shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vGarage = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vFacing = mat3(modelMatrix) * normal;`,
      )}`;
    shader.fragmentShader = `
      uniform sampler2D grimeMap;
      varying vec3 vGarage;
      varying vec3 vFacing;
      ${shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 facing = abs(vFacing);
        bool isOverhead = facing.y > max(facing.x, facing.z);
        float along = facing.x > facing.z ? vGarage.z + 2.7 : vGarage.x;
        vec2 grimeUv = isOverhead
          ? vec2(vGarage.x / ${GRIME.width}, 0.42 + 0.3 * abs(fract(vGarage.z / 5.0) - 0.5))
          : vec2(along / ${GRIME.width}, clamp(vGarage.y / ${GRIME.height}, 0.005, 0.995));
        diffuseColor.rgb *= texture2D(grimeMap, grimeUv).rgb;`,
      )}`;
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

/** 把反射方向修正到車庫的牆與燈高，讓同一張環境圖在車子移動時仍然對得上 */
export const withRoomReflection = (material, probePosition) =>
  patch(material, 'room-reflection', (shader) => {
    shader.uniforms.probePosition = probePosition;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <envmap_physical_pars_fragment>',
      `uniform vec3 probePosition;
      const vec3 ROOM_MIN = vec3(-17.0, 0.0, -16.9);
      const vec3 ROOM_MAX = vec3(11.2, 2.52, 10.9);

      vec3 towardRoomSurface(vec3 direction) {
        vec3 position = cameraPosition - vViewPosition * mat3(viewMatrix);
        vec3 distances = (mix(ROOM_MIN, ROOM_MAX, step(0.0, direction)) - position) / direction;
        float nearest = max(0.0, min(min(distances.x, distances.y), distances.z));
        return position + direction * nearest - probePosition;
      }
      ${THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
        'envMapRotation * reflectVec',
        'envMapRotation * towardRoomSurface(reflectVec)',
      )}`,
    );
  });

/**
 * 車身損傷貼圖的展開方式，車身座標以車子中心為原點（x 往車頭、y 往上、z 往副駕側）：
 * 左側、右側、車頭加車尾各佔一列，橫向 5.12 公尺（車頭與車尾各 2.56 公尺），高 1.28 公尺。
 */
export const DAMAGE_MAP = {
  length: 5.12,
  bottom: 0.1,
  height: 1.28,
  rows: 3,
  /** 凹痕記錄的是從這兩個平面往車內壓進去多深 */
  sidePlane: 1.1,
  endPlane: 2.5,
};

/** 車身一塊，四片車門各一塊：車門打開時損傷要跟著門走 */
export const PANELS = 5;

const DAMAGE_LOOKUP = `
  const float SQUASH = 0.9;
  uniform bool isDamaged;
  uniform mat4 toBody[${PANELS}];
  uniform sampler2D dents;
  /** 引擎蓋後緣（x）與前緣（y）在車子中心前方多遠、最低多高（z） */
  uniform vec3 hood;

  float damageRow(float height, float row) {
    float t = clamp((height - ${DAMAGE_MAP.bottom}) / ${DAMAGE_MAP.height}, 0.01, 0.99);
    return (row + t) / ${DAMAGE_MAP.rows}.0;
  }
  vec2 sideUv(vec3 p) {
    return vec2(p.x / ${DAMAGE_MAP.length} + 0.5, damageRow(p.y, p.z < 0.0 ? 0.0 : 1.0));
  }
  vec2 endUv(vec3 p) {
    float t = clamp(p.z / ${DAMAGE_MAP.length} + 0.25, 0.0, 0.5);
    return vec2(t + (p.x > 0.0 ? 0.0 : 0.5), damageRow(p.y, 2.0));
  }
  /** 車身表面超出凹痕底部多少公尺：正的代表被壓到，負的代表還沒碰到 */
  float pastSideDent(vec3 p) {
    return abs(p.z) - ${DAMAGE_MAP.sidePlane} + texture2D(dents, sideUv(p)).r;
  }
  float pastEndDent(vec3 p) {
    return abs(p.x) - ${DAMAGE_MAP.endPlane} + texture2D(dents, endUv(p)).r;
  }
  /** 車頭縮短後，引擎蓋往上拱多高 */
  float hoodRise(vec3 p) {
    float along = (p.x - hood.x) / (hood.y - hood.x);
    if (along <= 0.0 || along >= 1.0 || p.y < hood.z) return 0.0;
    float shortened = max(0.0, pastEndDent(vec3(hood.y, hood.z, p.z)));
    float height = 0.42 * sqrt(shortened * (hood.y - hood.x));
    return height * smoothstep(0.0, 0.6, along) * smoothstep(1.0, 0.6, along)
      * smoothstep(hood.z, hood.z + 0.08, p.y) * smoothstep(0.86, 0.6, abs(p.z));
  }
`;

export const MOST_CRACKS = 4;

/** 玻璃裂痕：從撞擊點放射出去的線，加上一圈圈斷續的網 */
const CRACKS = `
  /** 撞擊點與裂開的半徑（公尺） */
  uniform vec4 cracks[${MOST_CRACKS}];

  float crackHash(float n) { return fract(sin(n * 91.17) * 47453.5); }

  float crackAt(vec3 p) {
    const float SPOKES = 19.0;
    const float TURN = 6.2832;
    float width = 0.0004 + 0.22 * length(fwidth(p));
    float strongest = 0.0;
    for (int i = 0; i < ${MOST_CRACKS}; i++) {
      float radius = cracks[i].w;
      vec3 d = p - cracks[i].xyz;
      bool isSideWindow = abs(cracks[i].z) > 0.7;
      vec2 slope = vec2(-0.88 * sign(cracks[i].x), 0.475);
      vec2 u = isSideWindow ? d.xy : vec2(d.z, dot(d.xy, slope));
      float r = length(u);
      if (r >= radius || dot(p, cracks[i].xyz) < 0.0) continue;
      float seed = 13.0 * cracks[i].x + 7.0 * cracks[i].z;
      float turns = atan(u.y, u.x) / TURN * SPOKES + 0.12 * sin(9.0 * r + seed);
      float spoke = floor(turns);
      float bend = 0.5 + 0.5 * (crackHash(spoke + seed) - 0.5);
      float toSpoke = abs(fract(turns) - bend) * TURN * r / SPOKES;
      float reach = radius * (0.45 + 0.55 * crackHash(spoke * 3.1 + seed));
      float line = (1.0 - smoothstep(width, 2.0 * width, toSpoke)) * step(r, reach);
      float rings = 8.0 * pow(r / radius, 0.6) + 0.6 * crackHash(spoke + 2.0 * seed);
      float toRing = abs(fract(rings) - 0.5) * radius * pow(r / radius, 0.4) / 4.8;
      float web = (1.0 - smoothstep(width, 2.0 * width, toRing))
        * step(0.45, crackHash(7.0 * floor(rings) + spoke + seed)) * smoothstep(0.75 * radius, 0.1, r);
      float crushed = smoothstep(0.075, 0.02, r + 0.03 * crackHash(floor(3.0 * turns)));
      strongest = max(strongest, max(line * smoothstep(radius, 0.5 * radius, r), max(0.8 * web, crushed)));
    }
    return strongest;
  }
`;
const CRACKED_GLASS = `#include <opaque_fragment>
  if (isDamaged) gl_FragColor = mix(gl_FragColor, vec4(vec3(0.13), 0.8), 0.8 * crackAt(vBodyPosition));`;

/** 撞壞的燈不亮 */
const BREAK_LAMP = `#include <color_fragment>
  if (isDamaged && max(pastSideDent(vBodyPosition), pastEndDent(vBodyPosition)) > 0.03) {
    diffuseColor.rgb *= 0.01;
  }`;

/** 凹痕把頂點往車內壓，明暗則逐像素由凹痕的斜率算出；刮痕蓋掉漆面的顏色與光澤 */
export const withDamage = (material, damage) => {
  const isLamp = material.isMeshBasicMaterial;
  const isGlass = /^glass/.test(material.name);
  return patch(material, isGlass ? 'damaged-glass' : 'damage', (shader) => {
    Object.assign(shader.uniforms, damage);
    shader.vertexShader = `
      attribute float panel;
      varying vec3 vBodyPosition;
      flat varying int vPanel;
      ${DAMAGE_LOOKUP}
      ${shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vPanel = int(panel + 0.5);
        mat4 worldToBody = toBody[vPanel];
        vBodyPosition = (worldToBody * modelMatrix * vec4(transformed, 1.0)).xyz;
        if (isDamaged) {
          vec3 inward = SQUASH * vec3(
            -sign(vBodyPosition.x) * max(0.0, pastEndDent(vBodyPosition)),
            hoodRise(vBodyPosition) / SQUASH,
            -sign(vBodyPosition.z) * max(0.0, pastSideDent(vBodyPosition))
          );
          mvPosition += viewMatrix * vec4(inward * mat3(worldToBody), 0.0);
          gl_Position = projectionMatrix * mvPosition;
        }`,
      )}`;
    shader.fragmentShader = `
      ${shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
      varying vec3 vBodyPosition;
      flat varying int vPanel;
      uniform sampler2D scratches;
      ${DAMAGE_LOOKUP}
      ${isGlass ? CRACKS : ''}

      vec4 scratch = vec4(0.0);

      vec3 dentedNormal(vec3 viewNormal) {
        mat3 worldToBody = mat3(toBody[vPanel]);
        vec3 normal = worldToBody * inverseTransformDirection(viewNormal, viewMatrix);
        vec3 p = vBodyPosition;
        float pastSide = pastSideDent(p);
        float pastEnd = pastEndDent(p);
        bool isSide = pastSide > pastEnd;
        float past = max(pastSide, pastEnd);
        vec2 uv = isSide ? sideUv(p) : endUv(p);
        scratch = texture2D(scratches, uv) * smoothstep(-0.06, -0.025, past);

        vec2 texel = 1.0 / vec2(textureSize(dents, 0));
        vec2 slope = vec2(
          texture2D(dents, uv + vec2(texel.x, 0.0)).r - texture2D(dents, uv - vec2(texel.x, 0.0)).r,
          texture2D(dents, uv + vec2(0.0, texel.y)).r - texture2D(dents, uv - vec2(0.0, texel.y)).r
        ) / (2.0 * texel * vec2(${DAMAGE_MAP.length}, ${DAMAGE_MAP.height * DAMAGE_MAP.rows}));
        vec3 outward = isSide ? vec3(0.0, 0.0, sign(p.z)) : vec3(sign(p.x), 0.0, 0.0);
        vec3 dentNormal = normalize(outward + vec3(isSide ? slope.x : 0.0, slope.y, isSide ? 0.0 : slope.x));
        float facing = dot(normal, outward);
        float amount = smoothstep(0.0, 0.006, past) * smoothstep(0.05, 0.3, facing) * SQUASH;
        normal = normalize(mix(normal, dentNormal, amount));
        const float STEP = 0.02;
        normal = normalize(normal - vec3(
          hoodRise(p + vec3(STEP, 0.0, 0.0)) - hoodRise(p - vec3(STEP, 0.0, 0.0)),
          0.0,
          hoodRise(p + vec3(0.0, 0.0, STEP)) - hoodRise(p - vec3(0.0, 0.0, STEP))
        ) / (2.0 * STEP));
        return normalize((viewMatrix * vec4(normal * worldToBody, 0.0)).xyz);
      }`,
        )
        .replace('#include <color_fragment>', isLamp ? BREAK_LAMP : '$&')
        .replace('#include <opaque_fragment>', isGlass ? CRACKED_GLASS : '$&')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if (isDamaged) {
            normal = dentedNormal(normal);
            nonPerturbedNormal = normal;
          }`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          material.diffuseColor = material.diffuseColor * (1.0 - scratch.a) + scratch.rgb;
          material.diffuseContribution = material.diffuseContribution * (1.0 - scratch.a) + scratch.rgb;
          material.roughness = mix(material.roughness, 0.7, scratch.a);
          #ifdef USE_CLEARCOAT
            material.clearcoat *= 1.0 - scratch.a;
          #endif`,
        )}`;
  });
};

/**
 * 路上開的車都有灰：車頂與引擎蓋一層薄塵、下半截泥水噴濺、側面雨痕，漆面反光也不是完美的平面。
 * 要先套 withDamage（用它算好的車身座標）。dirt 見 textures/car-dirt，amount 0 到 1 是多髒
 */
export const withDirt = (material, { dirt, ripple, amount }) =>
  patch(material, 'dirt', (shader) => {
    Object.assign(shader.uniforms, {
      dirtMap: { value: dirt },
      rippleMap: { value: ripple },
      dirtiness: { value: amount },
    });
    shader.fragmentShader = `
      uniform sampler2D dirtMap, rippleMap;
      uniform float dirtiness;
      ${shader.fragmentShader
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          vec3 facing = abs(mat3(toBody[vPanel]) * inverseTransformDirection(normalize(vNormal), viewMatrix));
          vec2 onPanel = facing.y > max(facing.x, facing.z) ? vBodyPosition.xz
            : facing.z > facing.x ? vBodyPosition.xy : vBodyPosition.zy;
          vec3 grime = texture2D(dirtMap, onPanel / 1.6).rgb;
          float low = smoothstep(0.95, 0.12, vBodyPosition.y);
          float dirtCover = dirtiness * clamp(
            low * low * (0.25 + 0.9 * grime.g)
            + grime.r * (0.08 + 0.3 * smoothstep(0.6, 1.0, facing.y))
            + 0.22 * grime.b * smoothstep(0.7, 0.3, facing.y),
            0.0, 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.135, 0.112), dirtCover);
          roughnessFactor = mix(roughnessFactor, 0.9, dirtCover);
          metalnessFactor *= 1.0 - dirtCover;`,
        )
        .replace(
          '#include <clearcoat_normal_fragment_maps>',
          `#include <clearcoat_normal_fragment_maps>
          #ifdef USE_CLEARCOAT
            clearcoatNormal = normalize(
              clearcoatNormal + vec3((texture2D(rippleMap, onPanel * 7.0).xy - 0.5) * 0.028, 0.0));
          #endif`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat *= 1.0 - 0.85 * dirtCover;
          #endif`,
        )}`;
  });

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

/** 積水的地方粗糙度接近 0，水面是平的，不帶地坪的顆粒 */
const STILL_WATER = THREE.ShaderChunk.normal_fragment_maps.replace(
  'mapN.xy *= normalScale;',
  'mapN.xy *= normalScale * smoothstep(0.08, 0.3, roughnessFactor);',
);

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
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      STILL_WATER,
    );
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
