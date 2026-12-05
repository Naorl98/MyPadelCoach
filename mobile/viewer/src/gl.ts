// A very small WebGL renderer for one textured body. Draws only when asked (no animation loop of its own).
import { GROUPS, rotation, type Angle, type Group, type Mesh, type View } from './model';

const VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec2 aUv;
uniform mat3 uRot; uniform vec4 uFit; // x scale, y scale, pan x, pan y
varying vec2 vUv; varying vec3 vNrm; varying vec3 vPos;
void main() {
  vec3 p = uRot * aPos;
  vUv = aUv; vNrm = uRot * aNrm; vPos = aPos;
  gl_Position = vec4((p.x + uFit.z) * uFit.x, (p.y + uFit.w) * uFit.y, -p.z * 0.5, 1.0);
}`;
// A photographed surface shows the photo's own colours with only a slight shading so the shape reads.
// Anything without a photo (no texture, outside the picture, or cut away as background) is hatched grey.
const FS = `
precision mediump float;
uniform sampler2D uTex; uniform float uHas;
varying vec2 vUv; varying vec3 vNrm; varying vec3 vPos;
void main() {
  vec4 c = vec4(0.0);
  if (uHas > 0.5 && vUv.x >= 0.0 && vUv.x <= 1.0 && vUv.y >= 0.0 && vUv.y <= 1.0) c = texture2D(uTex, vUv);
  float stripe = step(0.5, fract((vPos.x + vPos.y + vPos.z) * 26.0));
  vec3 none = mix(vec3(0.74, 0.78, 0.84), vec3(0.60, 0.65, 0.73), stripe);
  vec3 col = c.a > 0.5 ? c.rgb / max(c.a, 0.001) : none;
  float light = 0.88 + 0.12 * max(dot(normalize(vNrm), normalize(vec3(0.25, 0.45, 0.85))), 0.0);
  gl_FragColor = vec4(col * light, 1.0);
}`;

export interface Renderer { draw(v: View): void; resize(): void; dispose(): void; lost: boolean }

export function createRenderer(canvas: HTMLCanvasElement, mesh: Mesh, textures: Partial<Record<Angle, HTMLCanvasElement>>, onLost: () => void): Renderer {
  const gl = (canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: false }) ?? canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
  if (!gl) throw new Error('no_webgl');
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const loc = { pos: gl.getAttribLocation(prog, 'aPos'), nrm: gl.getAttribLocation(prog, 'aNrm'), uv: gl.getAttribLocation(prog, 'aUv'), rot: gl.getUniformLocation(prog, 'uRot'), fit: gl.getUniformLocation(prog, 'uFit'), has: gl.getUniformLocation(prog, 'uHas'), tex: gl.getUniformLocation(prog, 'uTex') };
  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const buffers: WebGLBuffer[] = [], texs: WebGLTexture[] = [];
  const parts = GROUPS.map((g: Group) => {
    const p = mesh[g];
    const buf = (a: number[]) => { const b = gl.createBuffer()!; buffers.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW); return b; };
    let tex: WebGLTexture | null = null;
    const src = g === 'none' ? undefined : textures[g];
    if (src && src.width <= maxTex && src.height <= maxTex) {
      tex = gl.createTexture()!; texs.push(tex);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    return { n: p.pos.length / 3, pos: buf(p.pos), nrm: buf(p.nrm), uv: buf(p.uv), tex };
  });
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.87, 0.9, 0.94, 1);
  const r: Renderer = {
    lost: false,
    resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    draw(v: View) {
      if (r.lost) return;
      r.resize();
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const m = rotation(v.yaw, v.pitch);
      gl.uniformMatrix3fv(loc.rot, false, new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]])); // column-major
      // the whole racket (height 1) fits with a margin; a wide canvas does not stretch it
      const s = (2 / 1.16) * v.zoom, ar = canvas.width / canvas.height;
      gl.uniform4f(loc.fit, ar >= 1 ? s / ar : s, ar >= 1 ? s : s * ar, v.panX, v.panY);
      for (const p of parts) {
        if (!p.n) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, p.pos); gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.nrm); gl.enableVertexAttribArray(loc.nrm); gl.vertexAttribPointer(loc.nrm, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.uv); gl.enableVertexAttribArray(loc.uv); gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, p.tex); gl.uniform1i(loc.tex, 0); gl.uniform1f(loc.has, p.tex ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, p.n);
      }
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost);
      for (const b of buffers) gl.deleteBuffer(b);
      for (const t of texs) gl.deleteTexture(t);
      gl.deleteProgram(prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext(); // give the GPU memory back now, not at garbage collection
    },
  };
  const lost = (e: Event) => { e.preventDefault(); r.lost = true; onLost(); };
  canvas.addEventListener('webglcontextlost', lost);
  return r;
}
