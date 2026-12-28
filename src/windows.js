// Windows lit after dark on the houses round the airports: about two houses in three, half of the windows of each, in warm light.
// Far away the pattern turns into its average, so nothing flickers. houseK follows the time of day like the lights of the towns (0 by day).
export const houseK = { value: 0 };
// mat: material of an instanced box, one metre a side before its matrix; sunk: metres of it below the ground
export function litWindows(mat, sunk, name) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    sh.uniforms.uHouseK = houseK;
    sh.vertexShader = sh.vertexShader.replace(
      '#include <common>',
      '#include <common>\nvarying vec4 vWin; varying vec2 vWinR;'
    ).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      { vec3 hs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vec2 hp = instanceMatrix[3].xz;
        float side = abs(normal.x) > 0.7 ? 1.0 : 0.0, along = side > 0.5 ? hs.z : hs.x;
        vWin = vec4((side > 0.5 ? position.z : position.x) * along, position.y * hs.y - ${sunk.toFixed(1)}, abs(normal.y) < 0.2 ? 1.0 : 0.0, along * 0.5);
        vWinR = vec2(fract(sin(dot(hp, vec2(12.9898, 78.233))) * 43758.5453), fract(sin(dot(hp, vec2(39.3461, 11.135))) * 24634.6345)); }`
    );
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uHouseK; varying vec4 vWin; varying vec2 vWinR;'
    ).replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      if (uHouseK > 0.0) {
        float lit = step(vWinR.x, 0.66) * step(0.5, vWin.z); vec2 gw = vec2(vWin.x / 3.4 + 0.5, vWin.y / 3.1), pw = max(fwidth(gw), vec2(0.001)), cw = floor(gw), fw = gw - cw;
        float rw = fract(sin(dot(cw, vec2(17.13, 41.71)) + floor(vWinR.y * 512.0)) * 9341.13), away = smoothstep(0.3, 0.9, max(pw.x, pw.y));
        vec2 ew = smoothstep(vec2(0.32, 0.36) - pw, vec2(0.32, 0.36) + pw, fw) * (1.0 - smoothstep(vec2(0.68, 0.72) - pw, vec2(0.68, 0.72) + pw, fw));
        float inside = step(abs(cw.x * 3.4) + 1.2, vWin.w) * step(0.0, vWin.y), win = mix(ew.x * ew.y * step(rw, 0.5) * inside, 0.075, away);
        totalEmissiveRadiance += mix(vec3(1.0, 0.56, 0.22), vec3(1.0, 0.82, 0.6), step(0.75, vWinR.y)) * (uHouseK * lit * win * 0.9);
      }`
    );
  };
  mat.customProgramCacheKey = () => 'windows-' + name;
}
