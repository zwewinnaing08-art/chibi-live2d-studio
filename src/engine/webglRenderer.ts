import type { Live2DPartMeta, ParamValues, RenderOptions, RigManifest } from '../types/live2d';
import { evalBezierPath1D, evalCubicWarpDelta } from './bezierWarp';

interface LoadedPart {
  meta: Live2DPartMeta;
  texture: WebGLTexture;
  vertexBuffer: WebGLBuffer;
  uvBuffer: WebGLBuffer;
  indexBuffer: WebGLBuffer;
  wireIndexBuffer: WebGLBuffer;
  indexCount: number;
  wireIndexCount: number;
  basePositions: Float32Array;
  deformedPositions: Float32Array;
  uvs: Float32Array;
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;

uniform vec2 u_canvasSize;
uniform vec2 u_viewportSize;
uniform float u_zoom;
uniform vec2 u_pan;
uniform vec2 u_offsetPx;

out vec2 v_uv;

void main() {
  v_uv = a_uv;
  float modelAspect = u_canvasSize.x / u_canvasSize.y;
  float viewAspect = u_viewportSize.x / u_viewportSize.y;

  float scaleX = 1.0;
  float scaleY = 1.0;
  if (viewAspect > modelAspect) {
    scaleX = modelAspect / viewAspect;
  } else {
    scaleY = viewAspect / modelAspect;
  }

  vec2 norm = ((a_pos + u_offsetPx) / u_canvasSize) * 2.0 - 1.0;
  norm.y = -norm.y;

  vec2 fitted = vec2(norm.x * scaleX, norm.y * scaleY) * u_zoom + u_pan;
  gl_Position = vec4(fitted, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;

uniform sampler2D u_tex;
uniform float u_opacity;
uniform float u_alphaCutoff;
uniform float u_ledGlow;
uniform float u_cheekBlush;
uniform float u_sparkleBoost;
uniform int u_mode; // 0 = normal, 1 = wireframe, 2 = stencil-mask, 3 = cast-shadow

out vec4 outColor;

void main() {
  if (u_mode == 1) {
    outColor = vec4(0.32, 0.78, 1.0, 0.44);
    return;
  }

  vec4 c = texture(u_tex, v_uv);
  if (u_mode == 2) {
    if (c.a < u_alphaCutoff) discard;
    outColor = vec4(1.0);
    return;
  }

  if (c.a <= 0.002) discard;

  // Dynamic anime bangs cast shadow (soft cool-violet skin tint)
  if (u_mode == 3) {
    float sa = c.a * u_opacity;
    vec3 shadowCol = vec3(0.24, 0.19, 0.42);
    outColor = vec4(shadowCol * sa, sa);
    return;
  }

  // Iridescent star hairpin / charm subtle prismatic shimmer glow
  if (u_ledGlow > 0.001) {
    float brightMask = smoothstep(0.55, 0.96, max(c.r, max(c.g, c.b)));
    float warmGold = smoothstep(0.52, 0.90, c.r) * smoothstep(0.42, 0.85, c.g);
    c.rgb += vec3(0.24, 0.18, 0.34) * brightMask * u_ledGlow * 0.42;
    c.rgb += vec3(0.28, 0.22, 0.08) * warmGold * u_ledGlow * 0.35;
    c.rgb = min(c.rgb, vec3(1.0));
  }

  // Glossy Eye Jelly & Starry specular boost
  if (u_sparkleBoost > 0.001) {
    c.rgb = min(vec3(1.0), c.rgb * (1.0 + u_sparkleBoost * 0.32));
  }

  // Dynamic rosy cheek blush tailored to chibi face_base inner cheeks
  if (u_cheekBlush > 0.001) {
    vec2 leftCheek = vec2(0.28, 0.74);
    vec2 rightCheek = vec2(0.72, 0.74);
    float dL = length((v_uv - leftCheek) * vec2(1.05, 1.55));
    float dR = length((v_uv - rightCheek) * vec2(1.05, 1.55));
    float blush = (smoothstep(0.20, 0.02, dL) + smoothstep(0.20, 0.02, dR)) * u_cheekBlush * 0.38;
    c.rgb = mix(c.rgb, vec3(1.0, 0.44, 0.58), clamp(blush, 0.0, 0.46));
  }

  float finalA = c.a * u_opacity;
  outColor = vec4(c.rgb * finalA, finalA);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Failed to create shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${log}`);
  }
  return sh;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Failed to load ${url}: ${String(e)}`));
    img.src = url;
  });
}

function rotate2D(x: number, y: number, px: number, py: number, rad: number): [number, number] {
  const dx = x - px;
  const dy = y - py;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [px + dx * c - dy * s, py + dx * s + dy * c];
}

export class Live2DWebGLRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private manifest: RigManifest | null = null;
  private parts: LoadedPart[] = [];
  private partMap = new Map<string, LoadedPart>();
  private disposed = false;
  private tailPhase = 0;
  private lastRenderTimeSec = -1;

  private warpDx = new Float32Array(16);
  private warpDy = new Float32Array(16);

  private uCanvasSize: WebGLUniformLocation | null = null;
  private uViewportSize: WebGLUniformLocation | null = null;
  private uZoom: WebGLUniformLocation | null = null;
  private uPan: WebGLUniformLocation | null = null;
  private uOffsetPx: WebGLUniformLocation | null = null;
  private uTex: WebGLUniformLocation | null = null;
  private uOpacity: WebGLUniformLocation | null = null;
  private uAlphaCutoff: WebGLUniformLocation | null = null;
  private uLedGlow: WebGLUniformLocation | null = null;
  private uCheekBlush: WebGLUniformLocation | null = null;
  private uSparkleBoost: WebGLUniformLocation | null = null;
  private uMode: WebGLUniformLocation | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      stencil: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 is not supported in this browser.');
    this.gl = gl;
    this.program = createProgram(gl);

    this.uCanvasSize = gl.getUniformLocation(this.program, 'u_canvasSize');
    this.uViewportSize = gl.getUniformLocation(this.program, 'u_viewportSize');
    this.uZoom = gl.getUniformLocation(this.program, 'u_zoom');
    this.uPan = gl.getUniformLocation(this.program, 'u_pan');
    this.uOffsetPx = gl.getUniformLocation(this.program, 'u_offsetPx');
    this.uTex = gl.getUniformLocation(this.program, 'u_tex');
    this.uOpacity = gl.getUniformLocation(this.program, 'u_opacity');
    this.uAlphaCutoff = gl.getUniformLocation(this.program, 'u_alphaCutoff');
    this.uLedGlow = gl.getUniformLocation(this.program, 'u_ledGlow');
    this.uCheekBlush = gl.getUniformLocation(this.program, 'u_cheekBlush');
    this.uSparkleBoost = gl.getUniformLocation(this.program, 'u_sparkleBoost');
    this.uMode = gl.getUniformLocation(this.program, 'u_mode');
  }

  public async loadRig(manifest: RigManifest): Promise<void> {
    const gl = this.gl;
    // Cleanly release GPU resources from any previous character before hot-swapping
    for (const old of this.parts) {
      gl.deleteTexture(old.texture);
      gl.deleteBuffer(old.vertexBuffer);
      gl.deleteBuffer(old.uvBuffer);
      gl.deleteBuffer(old.indexBuffer);
      gl.deleteBuffer(old.wireIndexBuffer);
    }
    this.manifest = manifest;
    this.parts = [];
    this.partMap.clear();

    const sorted = [...manifest.parts].sort((a, b) => a.zIndex - b.zIndex);
    const images = await Promise.all(sorted.map((p) => loadImage(p.src)));
    if (this.disposed) return;

    for (let i = 0; i < sorted.length; i++) {
      const meta = sorted[i];
      const img = images[i];

      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);

      const cols = Math.max(2, meta.meshCols);
      const rows = Math.max(2, meta.meshRows);
      const vertCount = (cols + 1) * (rows + 1);
      const basePositions = new Float32Array(vertCount * 2);
      const deformedPositions = new Float32Array(vertCount * 2);
      const uvs = new Float32Array(vertCount * 2);

      let vi = 0;
      for (let r = 0; r <= rows; r++) {
        const v = r / rows;
        const py = meta.bounds.y + v * meta.bounds.h;
        for (let c = 0; c <= cols; c++) {
          const u = c / cols;
          const px = meta.bounds.x + u * meta.bounds.w;
          basePositions[vi] = px;
          basePositions[vi + 1] = py;
          deformedPositions[vi] = px;
          deformedPositions[vi + 1] = py;
          uvs[vi] = u;
          uvs[vi + 1] = v;
          vi += 2;
        }
      }

      const indices: number[] = [];
      const wireIndices: number[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const tl = r * (cols + 1) + c;
          const tr = tl + 1;
          const bl = tl + (cols + 1);
          const br = bl + 1;
          indices.push(tl, bl, tr, tr, bl, br);
          wireIndices.push(tl, tr, tr, br, br, bl, bl, tl, tl, br);
        }
      }

      const vertexBuffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, deformedPositions, gl.DYNAMIC_DRAW);

      const uvBuffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);

      const indexBuffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

      const wireIndexBuffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIndexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(wireIndices), gl.STATIC_DRAW);

      const loaded: LoadedPart = {
        meta: { ...meta },
        texture: tex,
        vertexBuffer,
        uvBuffer,
        indexBuffer,
        wireIndexBuffer,
        indexCount: indices.length,
        wireIndexCount: wireIndices.length,
        basePositions,
        deformedPositions,
        uvs,
      };
      this.parts.push(loaded);
      this.partMap.set(meta.id, loaded);
    }
  }

  public updatePartState(partStates: Record<string, { visible: boolean; opacity: number }>): void {
    for (const p of this.parts) {
      const st = partStates[p.meta.id];
      if (st) {
        p.meta.visible = st.visible;
        p.meta.opacity = st.opacity;
      }
    }
  }

  private deformPart(
    part: LoadedPart,
    p: ParamValues,
    manifest: RigManifest,
    timeSec: number
  ): { opacity: number; ledGlow: number; cheekBlush: number; sparkleBoost: number } {
    const W = manifest.canvasWidth;
    const H = manifest.canvasHeight;
    const id = part.meta.id;

    const ax = p.ParamAngleX / 30;
    const ay = p.ParamAngleY / 30;
    const azRad = (p.ParamAngleZ * Math.PI) / 180;
    const bx = p.ParamBodyAngleX / 15;
    const by = p.ParamBodyAngleY / 10;
    const bzRad = (p.ParamBodyAngleZ * Math.PI) / 180;
    const breath = p.ParamBreath;

    const bodyPivotX = W * 0.5;
    const bodyPivotY = H * 0.90;
    const neckBase0X = manifest.neckPivot[0] * W;
    const neckBase0Y = manifest.neckPivot[1] * H;
    const headBase0X = manifest.headPivot[0] * W;
    const headBase0Y = manifest.headPivot[1] * H;

    // ------------------------------------------------------------------
    // 1. UNIFIED BODY FORWARD KINEMATICS (Chibi-calibrated)
    // ------------------------------------------------------------------
    const calcUpperW = (canvasY: number): number =>
      Math.max(0, Math.min(1.08, (bodyPivotY - canvasY) / Math.max(120, bodyPivotY - headBase0Y)));

    const evalBodyPoint = (
      xIn: number,
      yIn: number,
      depthParallax = 1.0,
      applyBreathLift = true
    ): [number, number] => {
      const uw = calcUpperW(yIn);
      let nx = xIn + bx * 14 * uw * depthParallax;
      let ny = yIn - by * 7.5 * uw * depthParallax - (applyBreathLift ? breath * 6.5 * uw : 0);
      const relX = nx - bodyPivotX;
      nx = bodyPivotX + relX * (1 - Math.abs(bx) * 0.045 * uw);
      const rollTheta = bzRad * 0.48 * Math.min(1, 0.30 + 0.70 * uw);
      return rotate2D(nx, ny, bodyPivotX, bodyPivotY, rollTheta);
    };

    const [liveNeckBaseX, liveNeckBaseY] = evalBodyPoint(neckBase0X, neckBase0Y, 1.0, true);
    const neckBaseUW = calcUpperW(neckBase0Y);
    const liveBodyRollAtNeck = bzRad * 0.48 * Math.min(1, 0.30 + 0.70 * neckBaseUW);

    // ------------------------------------------------------------------
    // 2. TWO-TIER NECK → HEAD FORWARD KINEMATICS (0.00px detachment!)
    // ------------------------------------------------------------------
    const neckRoll = azRad * 0.30;
    const neckFollowX = ax * 5.8;
    const neckLenScale = 1 + ay * 0.12;
    const neckVecX = headBase0X - neckBase0X + neckFollowX;
    const neckVecY = (headBase0Y - neckBase0Y) * neckLenScale;
    const [liveHeadPivotX, liveHeadPivotY] = rotate2D(
      liveNeckBaseX + neckVecX,
      liveNeckBaseY + neckVecY,
      liveNeckBaseX,
      liveNeckBaseY,
      liveBodyRollAtNeck + neckRoll
    );
    const totalHeadRoll = liveBodyRollAtNeck + azRad * 0.76;

    const base = part.basePositions;
    const dst = part.deformedPositions;
    const uvs = part.uvs;
    const b = part.meta.bounds;

    let opacity = part.meta.opacity;
    let ledGlow = 0;
    let cheekBlush = 0;
    let sparkleBoost = 0;

    const openL = Math.max(0, Math.min(1.25, p.ParamEyeLOpen));
    const openR = Math.max(0, Math.min(1.25, p.ParamEyeROpen));
    const smileL = Math.max(0, Math.min(1, p.ParamEyeLSmile));
    const smileR = Math.max(0, Math.min(1, p.ParamEyeRSmile));
    const starry = Math.max(0, Math.min(1, p.ParamEyeStarry));
    const mouthOpen = Math.max(0, Math.min(1, p.ParamMouthOpenY));
    const mouthForm = Math.max(-1, Math.min(1, p.ParamMouthForm));
    const mouthFunnel = Math.max(0, Math.min(1, p.ParamMouthFunnel));
    const mouthPucker = Math.max(0, Math.min(1, p.ParamMouthPucker));
    const mouthX = Math.max(-1, Math.min(1, p.ParamMouthX));
    const cheekPuff = Math.max(0, Math.min(1, p.ParamCheekPuff));

    const closedFactorL = Math.max(
      openL < 0.32 ? (0.32 - openL) / 0.32 : 0,
      smileL > 0.76 && openL < 0.45 ? (smileL - 0.76) / 0.24 : 0
    );
    const closedFactorR = Math.max(
      openR < 0.32 ? (0.32 - openR) / 0.32 : 0,
      smileR > 0.76 && openR < 0.45 ? (smileR - 0.76) / 0.24 : 0
    );

    if (id === 'eye_L_closed') opacity *= Math.min(1, closedFactorL);
    if (id === 'eye_R_closed') opacity *= Math.min(1, closedFactorR);
    if (
      id === 'eye_L_sclera' ||
      id === 'eye_L_iris' ||
      id === 'eye_L_highlight_main' ||
      id === 'eye_L_highlight_sub' ||
      id === 'eye_L_lashes_upper' ||
      id === 'eye_L_lashes_lower'
    ) {
      opacity *= Math.max(0, 1 - closedFactorL * 1.15);
    }
    if (
      id === 'eye_R_sclera' ||
      id === 'eye_R_iris' ||
      id === 'eye_R_highlight_main' ||
      id === 'eye_R_highlight_sub' ||
      id === 'eye_R_lashes_upper' ||
      id === 'eye_R_lashes_lower'
    ) {
      opacity *= Math.max(0, 1 - closedFactorR * 1.15);
    }
    if (id === 'eye_L_starry') opacity *= starry * Math.max(0, 1 - closedFactorL * 1.2);
    if (id === 'eye_R_starry') opacity *= starry * Math.max(0, 1 - closedFactorR * 1.2);
    if (id === 'eye_L_crease') opacity *= Math.max(0.28, 1 - closedFactorL * 0.7);
    if (id === 'eye_R_crease') opacity *= Math.max(0.28, 1 - closedFactorR * 0.7);

    // Commercial 3-Mode Mouth Crossfade:
    // 1. mouth_closed (when mouthOpen near 0)
    // 2. mouth_pout (NB3 hand-drawn cute rounded O/U mouth when pucker or funnel dominates!)
    // 3. mouth_cavity + tongue + teeth + lip_open (5-layer Stencil A/I/E open smile!)
    const poutBlend = Math.max(
      0,
      Math.min(1, Math.max((mouthPucker - 0.30) * 2.2, (mouthFunnel - 0.42) * 2.1))
    );
    // Clean deadzone at mouthOpen <= 0.06 so closed mouth NEVER leaks a phantom open-mouth smudge
    const openAlpha = Math.max(0, Math.min(1, (mouthOpen - 0.06) * 6.5));

    if (id === 'mouth_closed') opacity *= Math.max(0, Math.min(1, 1 - (mouthOpen - 0.04) * 7.0));
    if (id === 'mouth_pout') opacity *= openAlpha * poutBlend;
    if (
      id === 'mouth_cavity' ||
      id === 'mouth_tongue' ||
      id === 'mouth_teeth' ||
      id === 'mouth_lip_open'
    ) {
      opacity *= openAlpha * (1 - poutBlend * 0.96);
    }
    if (id === 'mouth_teeth') {
      opacity *= Math.max(0.18, 1 - mouthPucker * 0.65 - mouthFunnel * 0.35);
    }

    if (id === 'star_hairpin' || id === 'star_charm') {
      ledGlow = Math.max(0, (p.ParamCatEarGlow - 0.35) * 0.95);
      sparkleBoost = 0.28 + (smileL + smileR) * 0.22 + Math.abs(p.ParamCatEarBounce) * 0.30;
    }
    if (id === 'face_base') cheekBlush = Math.max(0, p.ParamCheek);
    if (id.includes('highlight_main') || id.includes('highlight_sub') || id.includes('starry')) {
      sparkleBoost = 0.7 + (smileL + smileR) * 0.35 + starry * 0.45;
    }
    if (id === 'neck_shadow') {
      opacity *= Math.max(0.35, Math.min(1.0, 0.72 - ay * 0.35));
    }

    // Helper: 2.5D head-space transform anchored strictly to (liveHeadPivotX, liveHeadPivotY)
    // Uses balanced commercial Cubism parallax (no artificial linear tilt-shear that slants eyes!)
    const applyHeadTransform = (
      x: number,
      y: number,
      depthParallaxX: number,
      depthParallaxY: number,
      perspScale = 0.055
    ): [number, number] => {
      // Local coordinates relative to skull/chin pivot (headBase0X, headBase0Y)
      let rx = x - headBase0X + ax * 14.5 * depthParallaxX;
      let ry = y - headBase0Y - ay * 10.5 * depthParallaxY;

      // Clean symmetric 3D horizontal foreshortening (eyes stay strictly level on pitch!)
      const shrinkX = 1 - Math.abs(ax) * perspScale;
      // Subtle symmetric cylindrical curve on pitch (both left & right curve equally, zero slant!)
      const symCurveY = -Math.pow(rx / 180, 2) * ay * 2.2 * depthParallaxX;
      rx = rx * shrinkX;
      ry = ry + symCurveY;

      // Rotate around the EXACT live skull-base joint at top of neck (0.00px disconnect!)
      const [rotX, rotY] = rotate2D(rx, ry, 0, 0, totalHeadRoll);
      return [liveHeadPivotX + rotX, liveHeadPivotY + rotY];
    };

    // Helper: 3-tier anatomical neck deformation (manifest-driven collar Y so every character aligns seamlessly!)
    const neckCollarY = neckBase0Y + 8;
    const applyNeckDeform = (xIn: number, yIn: number): [number, number] => {
      // neckT = 0 at neck/collar base, 1.0 at chin joint, up to 1.4 on hidden upper overlap tab
      const neckSpan = Math.max(24, neckCollarY - headBase0Y);
      const neckT = Math.max(0, Math.min(1.4, (neckCollarY - yIn) / neckSpan));
      if (neckT <= 0.0001) {
        return evalBodyPoint(xIn, yIn, 1.0, true);
      }
      const clampedT = Math.min(1, neckT);
      const smoothW = clampedT * clampedT * (3 - 2 * clampedT);
      const overTab = Math.max(0, neckT - 1); // 0..0.4 hidden tab behind chin

      // Local vector from anatomical neck base (432, 412)
      let lx = xIn - neckBase0X;
      let ly = yIn - neckBase0Y;

      // Slightly taper hidden top tab width on extreme head turns so corners never poke past cheek
      const tabTaper = 1 - overTab * (0.14 + Math.abs(ax) * 0.16);
      lx *= tabTaper;

      // Vertical stretch on look-up / compression on look-down
      ly *= 1 + ay * 0.14 * clampedT;

      // Smooth cervical lateral lean following Head AngleX
      lx += neckFollowX * smoothW;

      // Two-tier cervical bend: mid-neck bends 32% of AngleZ, upper hidden tab follows smoothly toward Head Z
      const localBend = neckRoll * smoothW + (azRad * 0.36) * overTab;
      const [bxLocal, byLocal] = rotate2D(lx, ly, 0, 0, localBend);

      // Transform the bent neck point through the EXACT unified body FK
      const [rootX, rootY] = evalBodyPoint(neckBase0X, neckBase0Y, 1.0, true);
      const [finalDx, finalDy] = rotate2D(bxLocal, byLocal, 0, 0, liveBodyRollAtNeck);
      return [rootX + finalDx, rootY + finalDy];
    };

    // Precompute 4x4 Cubic Bezier Warp Grids for face_base, back_hair & skirt_pleated!
    if (id === 'face_base') {
      this.warpDx.fill(0);
      this.warpDy.fill(0);
      const puffX = cheekPuff * 12.0;
      const jawDrop = mouthOpen * 5.8;
      const turnCheek = ax * 6.2;
      // Row 2 (mid-cheeks)
      this.warpDx[8] = -puffX + turnCheek * 0.65;
      this.warpDx[9] = -puffX * 0.3 + turnCheek;
      this.warpDx[10] = puffX * 0.3 + turnCheek;
      this.warpDx[11] = puffX + turnCheek * 0.65;
      this.warpDy[8] = cheekPuff * 2.5;
      this.warpDy[11] = cheekPuff * 2.5;
      // Row 3 (chin tip anchored tightly near neck pivot so chin never slides off throat!)
      this.warpDx[12] = -puffX * 0.4 + turnCheek * 0.22;
      this.warpDx[13] = turnCheek * 0.18;
      this.warpDx[14] = turnCheek * 0.18;
      this.warpDx[15] = puffX * 0.4 + turnCheek * 0.22;
      this.warpDy[13] = jawDrop;
      this.warpDy[14] = jawDrop;
    } else if (id === 'back_hair') {
      this.warpDx.fill(0);
      this.warpDy.fill(0);
      const s1 = p.ParamHairBack1 * 19;
      const s2 = p.ParamHairBack2 * 36;
      const breathSpread = breath * 5.2;
      for (let c = 0; c < 4; c++) {
        const side = (c - 1.5) / 1.5;
        this.warpDx[4 + c] = s1 * 0.5;
        this.warpDx[8 + c] = s1 * 0.95 + side * breathSpread * 0.5;
        this.warpDx[12 + c] = s2 + side * breathSpread;
        this.warpDy[8 + c] = -Math.abs(s1) * 0.14;
        this.warpDy[12 + c] = -Math.abs(s2) * 0.19;
      }
    } else if (id === 'skirt_pleated') {
      // Independent Pleated Skirt 4x4 Cubic Bezier Cloth Deformer!
      // Row 0 = waist belt (locked to body), Row 1..3 = progressively billowing pleats!
      this.warpDx.fill(0);
      this.warpDy.fill(0);
      const sway1 = p.ParamSkirtSway * 16;
      const sway2 = p.ParamSkirtSway * 34;
      const flare = Math.abs(p.ParamSkirtSway) * 15 + breath * 4.0;
      for (let c = 0; c < 4; c++) {
        const side = (c - 1.5) / 1.5; // -1..1
        this.warpDx[4 + c] = sway1 * 0.45 + side * flare * 0.25;
        this.warpDx[8 + c] = sway1 * 0.95 + side * flare * 0.65;
        this.warpDx[12 + c] = sway2 + side * flare;
        this.warpDy[8 + c] = -Math.abs(sway1) * 0.12 - side * p.ParamSkirtSway * 3.5;
        this.warpDy[12 + c] = -Math.abs(sway2) * 0.18 - side * p.ParamSkirtSway * 6.0;
      }
    }

    const mouthScaleX =
      0.86 + mouthForm * 0.28 - mouthFunnel * 0.32 - mouthPucker * 0.38;
    const mouthScaleY =
      0.24 + mouthOpen * 0.92 + mouthFunnel * 0.24 - mouthPucker * 0.16;
    const mouthShiftX = mouthX * 7.5;

    const sharedEyeLCx = manifest.eyeLCenter[0] * W;
    const sharedEyeLCy = manifest.eyeLCenter[1] * H;
    const sharedEyeRCx = manifest.eyeRCenter[0] * W;
    const sharedEyeRCy = manifest.eyeRCenter[1] * H;

    for (let i = 0; i < base.length; i += 2) {
      const bx0 = base[i];
      const by0 = base[i + 1];
      const u = uvs[i];
      const v = uvs[i + 1];

      let x = bx0;
      let y = by0;

      if (id === 'body_inner') {
        if (by0 < neckCollarY) {
          [x, y] = applyNeckDeform(x, y);
        } else {
          const chestBell = Math.sin(Math.min(1, Math.max(0, (by0 - neckCollarY) / 210)) * Math.PI);
          x += (u - 0.5) * chestBell * breath * 4.2;
          [x, y] = evalBodyPoint(x, y, 1.0, true);
        }
      } else if (id === 'tail') {
        // Silky-smooth integrated-phase tail wag (zero frequency-jump jitter!)
        const rootX = part.meta.pivot[0] * W;
        const rootY = part.meta.pivot[1] * H;
        const happyAmp = 1 + (smileL + smileR) * 0.45;
        const ambientWag = Math.sin(this.tailPhase) * (0.075 * happyAmp);
        const wagAngle = ambientWag + p.ParamRibbonSway * 0.16 + p.ParamSkirtSway * 0.10;
        const tipDist = Math.min(1, Math.hypot(x - rootX, y - rootY) / 190);
        const tipCurve = Math.pow(tipDist, 1.45);
        y -= Math.sin(this.tailPhase * 1.4) * 2.4 * tipCurve * happyAmp;
        x += p.ParamRibbonSway * 11 * tipCurve;
        [x, y] = rotate2D(x, y, rootX, rootY, wagAngle * (0.35 + 0.65 * tipCurve));
        [x, y] = evalBodyPoint(x, y, 0.94, true);
      } else if (id === 'cape_lower') {
        const lapelSpread = (u - 0.5) * (breath * 5.2 + Math.abs(bx) * 3.0) * (0.25 + v * 0.75);
        const hemFloat = p.ParamSkirtSway * 10.5 * Math.pow(v, 1.5);
        x += lapelSpread + hemFloat;
        y -= Math.abs(p.ParamSkirtSway) * 2.6 * Math.pow(v, 1.45);
        [x, y] = evalBodyPoint(x, y, 1.03, true);
      } else if (id === 'cape_collar') {
        const lapelSpread = (u - 0.5) * (breath * 5.4 + Math.abs(bx) * 2.5) * (0.35 + v * 0.65);
        const hemFloat = p.ParamSkirtSway * 4.2 * Math.pow(v, 1.5);
        x += lapelSpread + hemFloat;
        [x, y] = evalBodyPoint(x, y, 1.04, true);
      } else if (id === 'skirt_pleated') {
        const [wdx, wdy] = evalCubicWarpDelta(u, v, this.warpDx, this.warpDy);
        x += wdx * 0.58;
        y += wdy * 0.58;
        [x, y] = evalBodyPoint(x, y, 1.02, true);
      } else if (id === 'pouch_belt') {
        const rootX = part.meta.pivot[0] * W;
        const rootY = part.meta.pivot[1] * H;
        const pouchWeight = Math.min(1, v / 0.55);
        x += p.ParamSkirtSway * 5.5 * pouchWeight;
        [x, y] = rotate2D(x, y, rootX, rootY, p.ParamSkirtSway * 0.035);
        [x, y] = evalBodyPoint(x, y, 1.05, true);
      } else if (id === 'star_charm') {
        const rootX = part.meta.pivot[0] * W;
        const rootY = part.meta.pivot[1] * H;
        const tipPow = Math.pow(v, 1.45);
        x += p.ParamRibbonSway * 18 * tipPow + p.ParamSkirtSway * 6 * v;
        y -= Math.abs(p.ParamRibbonSway) * 3.8 * tipPow;
        [x, y] = rotate2D(x, y, rootX, rootY, p.ParamRibbonSway * 0.12 + p.ParamSkirtSway * 0.04);
        [x, y] = evalBodyPoint(x, y, 1.06, true);
      } else if (id === 'arm_R' || id === 'arm_L') {
        const isLeft = id === 'arm_L';
        const shoulderX = part.meta.pivot[0] * W;
        const shoulderY = part.meta.pivot[1] * H;
        const armParam = isLeft ? p.ParamArmL : p.ParamArmR;

        const breathSwing = (breath - 0.5) * 0.048 * (isLeft ? -1 : 1);
        const physicsSwing = p.ParamSkirtSway * 0.048 + bzRad * 0.20;
        const manualSwing = armParam * 0.26 * (isLeft ? -1 : 1);

        const cuffWeight = Math.pow(v, 1.55);
        x += p.ParamRibbonSway * 5.5 * cuffWeight;

        [x, y] = rotate2D(x, y, shoulderX, shoulderY, breathSwing + physicsSwing + manualSwing);
        const [liveShX, liveShY] = evalBodyPoint(shoulderX, shoulderY, 1.0, true);
        const shRoll = bzRad * 0.48 * Math.min(1, 0.30 + 0.70 * calcUpperW(shoulderY));
        const [rxArm, ryArm] = rotate2D(x - shoulderX, y - shoulderY, 0, 0, shRoll);
        x = liveShX + rxArm;
        y = liveShY + ryArm;
      } else if (id === 'neck_shadow') {
        [x, y] = applyNeckDeform(x + ax * 4.0, y - ay * 4.0);
      } else if (id === 'back_hair') {
        const [wdx, wdy] = evalCubicWarpDelta(u, v, this.warpDx, this.warpDy);
        x += wdx * 0.85;
        y += wdy * 0.85;
        [x, y] = applyHeadTransform(x, y, -0.26, -0.18, 0.038);
      } else if (id === 'bun_R' || id === 'bun_L') {
        // Positive matched parallax so braided buns stay tightly seated under hood rim on ±30° yaw!
        const isLeft = id === 'bun_L';
        const sideSign = isLeft ? 1 : -1;
        const bpX = part.meta.pivot[0] * W;
        const bpY = part.meta.pivot[1] * H;
        const bounce = p.ParamCatEarBounce * 0.048 + p.ParamHairSide1 * 0.04;
        x = bpX + (x - bpX) * Math.max(0.84, 1 + ax * sideSign * 0.08);
        y = bpY + (y - bpY) * (1 + Math.abs(p.ParamCatEarBounce) * 0.025);
        [x, y] = rotate2D(x, y, bpX, bpY, bounce * sideSign);
        [x, y] = applyHeadTransform(x, y, 0.34, 0.42, 0.045);
      } else if (id === 'cat_ear_L' || id === 'cat_ear_R') {
        // Matched parallax right behind hood_main dome so ears NEVER drift or shear off the hat!
        const isLeft = id === 'cat_ear_L';
        const earPivotX = part.meta.pivot[0] * W;
        const earPivotY = part.meta.pivot[1] * H;
        const perk = ((smileL + smileR) * 0.5 * 0.085 + p.ParamCatEarBounce * 0.095) * (isLeft ? 1 : -1);
        const squash = 1 + p.ParamCatEarBounce * 0.038;
        y = earPivotY + (y - earPivotY) * squash;
        [x, y] = rotate2D(x, y, earPivotX, earPivotY, perk);

        const sideFactor = isLeft ? 1 : -1;
        x = earPivotX + (x - earPivotX) * (1 + ax * sideFactor * 0.05);
        [x, y] = applyHeadTransform(x, y, 0.54, 0.56, 0.048);
      } else if (id === 'hood_main') {
        // Rock-solid hood (gentle breath only — ZERO bouncy ear jitter on the main hat!)
        const hPivotY = part.meta.pivot[1] * H;
        const squashY = 1 + (breath - 0.5) * 0.008;
        y = hPivotY + (y - hPivotY) * squashY;
        [x, y] = applyHeadTransform(x, y, 0.56, 0.58, 0.048);
      } else if (id === 'star_hairpin') {
        // Anchored firmly to right hood rim with subtle playful shimmer wobble
        const pinX = part.meta.pivot[0] * W;
        const pinY = part.meta.pivot[1] * H;
        const bob = p.ParamAhoge * 0.085 + p.ParamCatEarBounce * 0.055 + ((smileL + smileR) * 0.5) * 0.05;
        const twinkleScale = 1 + 0.018 * Math.sin(timeSec * 3.0) + Math.abs(p.ParamCatEarBounce) * 0.02;
        x = pinX + (x - pinX) * twinkleScale;
        y = pinY + (y - pinY) * twinkleScale;
        [x, y] = rotate2D(x, y, pinX, pinY, bob);
        [x, y] = applyHeadTransform(x, y, 0.59, 0.59, 0.048);
      } else if (id === 'face_base') {
        const [wdx, wdy] = evalCubicWarpDelta(u, v, this.warpDx, this.warpDy);
        x += wdx;
        y += wdy;
        const chinLock = 1 - Math.pow(Math.max(0, (v - 0.64) / 0.36), 1.5) * 0.58;
        [x, y] = applyHeadTransform(x, y, 0.46 * chinLock, 0.42 * chinLock, 0.048);
      } else if (id === 'eye_L_sclera' || id === 'eye_R_sclera') {
        const isLeft = id === 'eye_L_sclera';
        const open = isLeft ? openL : openR;
        const smile = isLeft ? smileL : smileR;
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        const eyeCy = (isLeft ? sharedEyeLCy : sharedEyeRCy) + 4.0;

        const lidScaleY = 0.05 + Math.max(0.04, open) * 0.95;
        y = eyeCy + (y - eyeCy) * lidScaleY;
        if (smile > 0.01 && v > 0.50) {
          const arch = evalBezierPath1D(u, 0, 1.0, 1.0, 0);
          y -= smile * 4.8 * arch * ((v - 0.50) / 0.50);
        }

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_iris' || id === 'eye_R_iris') {
        const isLeft = id === 'eye_L_iris';
        const open = isLeft ? openL : openR;
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        const eyeCy = isLeft ? sharedEyeLCy : sharedEyeRCy;

        const gazeX = p.ParamEyeBallX * 8.5 + p.ParamEyeJellyX * 1.1;
        const gazeY = -p.ParamEyeBallY * 5.6 + p.ParamEyeJellyY * 0.9;
        const pupilScale = open > 1.02 ? 1 - (open - 1.02) * 0.16 : 1.0;
        const jellySquashX = 1 + p.ParamEyeJellyX * 0.032 - p.ParamEyeJellyY * 0.022;
        const jellySquashY = 1 - p.ParamEyeJellyX * 0.022 + p.ParamEyeJellyY * 0.035;

        x = eyeCx + (x - eyeCx) * pupilScale * jellySquashX + gazeX;
        y = eyeCy + (y - eyeCy) * pupilScale * jellySquashY + gazeY;

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_highlight_main' || id === 'eye_R_highlight_main') {
        const isLeft = id === 'eye_L_highlight_main';
        const open = isLeft ? openL : openR;
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        const eyeCy = isLeft ? sharedEyeLCy : sharedEyeRCy;

        const gazeX = p.ParamEyeBallX * 9.0 + p.ParamEyeJellyX * 2.8;
        const gazeY = -p.ParamEyeBallY * 6.0 + p.ParamEyeJellyY * 2.4;
        const blinkSquishY = 0.72 + Math.min(1, open) * 0.28;
        const blinkSpreadX = 1 + (1 - Math.min(1, open)) * 0.14;

        x = eyeCx + (x - eyeCx) * blinkSpreadX + gazeX;
        y = eyeCy + (y - eyeCy) * blinkSquishY + gazeY;

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_highlight_sub' || id === 'eye_R_highlight_sub') {
        const isLeft = id === 'eye_L_highlight_sub';
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        x += p.ParamEyeBallX * 8.0 - p.ParamEyeJellyX * 1.5;
        y += -p.ParamEyeBallY * 5.2 + p.ParamEyeJellyY * 1.8;

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_starry' || id === 'eye_R_starry') {
        const isLeft = id === 'eye_L_starry';
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        const eyeCy = isLeft ? sharedEyeLCy : sharedEyeRCy;
        const twinkle = 0.88 + 0.08 * Math.sin(timeSec * 4.5 + (isLeft ? 0.8 : 0));
        const starRot = Math.sin(timeSec * 2.2 + (isLeft ? 0.5 : 0)) * 0.08;
        const gazeX = p.ParamEyeBallX * 8.5 + p.ParamEyeJellyX * 2.4;
        const gazeY = -p.ParamEyeBallY * 5.6 + p.ParamEyeJellyY * 2.0;

        x = eyeCx + (x - eyeCx) * twinkle;
        y = eyeCy + (y - eyeCy) * twinkle;
        [x, y] = rotate2D(x, y, eyeCx, eyeCy, starRot);
        x += gazeX;
        y += gazeY;

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_lashes_upper' || id === 'eye_R_lashes_upper') {
        const isLeft = id === 'eye_L_lashes_upper';
        const open = isLeft ? openL : openR;
        const smile = isLeft ? smileL : smileR;
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;

        const closeAmt = Math.max(0, 1 - open);
        const wideAmt = Math.max(0, open - 1);
        const dropCurve = evalBezierPath1D(u, 0.55, 1.10, 1.10, 0.55);
        y += closeAmt * 22.0 * dropCurve - wideAmt * 4.5 * dropCurve;

        if (smile > 0.01) {
          const smileArc = evalBezierPath1D(u, 0.15, -0.42, -0.42, 0.15);
          y += smile * 3.2 * smileArc;
        }

        const wingWeight = isLeft ? Math.pow(u, 2.2) : Math.pow(1 - u, 2.2);
        y += p.ParamLashWiggle * 2.4 * wingWeight;
        x += p.ParamLashWiggle * 0.9 * wingWeight * (isLeft ? 1 : -1);

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_lashes_lower' || id === 'eye_R_lashes_lower') {
        const isLeft = id === 'eye_L_lashes_lower';
        const smile = isLeft ? smileL : smileR;
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        const arch = evalBezierPath1D(u, 0.1, 1.0, 1.0, 0.1);
        y -= smile * 4.8 * arch;

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_crease' || id === 'eye_R_crease') {
        const isLeft = id === 'eye_L_crease';
        const open = isLeft ? openL : openR;
        const smile = isLeft ? smileL : smileR;
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        const closeAmt = Math.max(0, 1 - open);
        const wideAmt = Math.max(0, open - 1);
        const curve = evalBezierPath1D(u, 0.5, 1.08, 1.08, 0.5);
        y += closeAmt * 13.0 * curve - wideAmt * 4.5 * curve - smile * 1.8 * curve;

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'eye_L_closed' || id === 'eye_R_closed') {
        const isLeft = id === 'eye_L_closed';
        const smile = isLeft ? smileL : smileR;
        const eyeCx = isLeft ? sharedEyeLCx : sharedEyeRCx;
        const arch = evalBezierPath1D(u, 0.1, 1.1, 1.1, 0.1);
        y += (0.55 - smile) * 5.8 * arch;

        const sideSign = isLeft ? 1 : -1;
        x = eyeCx + (x - eyeCx) * (1 - Math.max(0, -ax * sideSign) * 0.08);
        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'brow_L' || id === 'brow_R') {
        const isLeft = id === 'brow_L';
        const browY = isLeft ? p.ParamBrowLY : p.ParamBrowRY;
        const browAngle = isLeft ? p.ParamBrowLAngle : p.ParamBrowRAngle;
        const browForm = isLeft ? p.ParamBrowLForm : p.ParamBrowRForm;
        const cx = b.x + b.w * 0.5;
        const cy = b.y + b.h * 0.5;

        const archCurve = evalBezierPath1D(u, -0.3, 1.0, 1.0, -0.3);
        y -= browForm * 3.8 * archCurve;

        const angleRad = browAngle * 0.22 * (isLeft ? -1 : 1);
        [x, y] = rotate2D(x, y, cx, cy, angleRad);
        y -= browY * 10.0;

        [x, y] = applyHeadTransform(x, y, 0.68, 0.64, 0.048);
      } else if (id === 'mouth_closed') {
        const cx = b.x + b.w * 0.5;
        const cornerCurve = evalBezierPath1D(u, 1.0, -0.15, -0.15, 1.0);
        const widthFactor = Math.max(0.50, 0.94 + mouthForm * 0.20 - mouthPucker * 0.30);

        x = cx + (x - cx) * widthFactor + mouthShiftX;
        y -= mouthForm * 4.0 * cornerCurve;
        y -= mouthX * (u - 0.5) * 4.5;

        [x, y] = applyHeadTransform(x, y, 0.64, 0.58, 0.048);
      } else if (id === 'mouth_pout') {
        const cx = b.x + b.w * 0.5;
        const cy = b.y + b.h * 0.5;
        const poutScaleX = 0.75 + mouthFunnel * 0.36 - mouthPucker * 0.16;
        const poutScaleY = 0.58 + mouthOpen * 0.62 + mouthFunnel * 0.14 - mouthPucker * 0.10;
        x = cx + (x - cx) * poutScaleX + mouthShiftX * 0.85;
        y = cy + (y - cy) * poutScaleY;
        [x, y] = applyHeadTransform(x, y, 0.64, 0.58, 0.048);
      } else if (id === 'mouth_cavity' || id === 'mouth_lip_open') {
        const cx = b.x + b.w * 0.5;
        const topY = b.y + b.h * 0.24;
        const cornerLift = evalBezierPath1D(u, 1.0, 0.0, 0.0, 1.0) * (1 - v * 0.65);
        x = cx + (x - cx) * Math.max(0.45, mouthScaleX) + mouthShiftX;
        y = topY + (y - topY) * mouthScaleY - mouthForm * 3.8 * cornerLift;
        y -= mouthX * (u - 0.5) * 4.2;

        [x, y] = applyHeadTransform(x, y, 0.64, 0.58, 0.048);
      } else if (id === 'mouth_teeth') {
        const cx = b.x + b.w * 0.5;
        const topY = b.y + b.h * 0.22;
        x = cx + (x - cx) * Math.max(0.55, mouthScaleX * 0.92) + mouthShiftX * 0.85;
        y = topY + (y - topY) * (0.55 + mouthOpen * 0.45) - mouthForm * 1.5;

        [x, y] = applyHeadTransform(x, y, 0.64, 0.58, 0.048);
      } else if (id === 'mouth_tongue') {
        const cx = b.x + b.w * 0.5;
        const topY = b.y + b.h * 0.15;
        x = cx + (x - cx) * Math.max(0.5, mouthScaleX * 0.95) + mouthShiftX * 0.8;
        y = topY + (y - topY) * (0.38 + mouthOpen * 0.8) + mouthOpen * 3.0 + mouthPucker * 2.0;

        [x, y] = applyHeadTransform(x, y, 0.64, 0.58, 0.048);
      } else if (id === 'hair_side_R' || id === 'hair_side_L') {
        const isLeft = id === 'hair_side_L';
        const rootX = part.meta.pivot[0] * W;
        const rootY = part.meta.pivot[1] * H;
        const midW = Math.sin(v * Math.PI * 0.85);
        const tipW = Math.pow(v, 1.75);
        const asym = isLeft ? 1.04 : 0.96;
        const swayX = (p.ParamHairSide1 * 10 * midW + p.ParamHairSide2 * 18 * tipW) * asym;
        const liftY = -Math.abs(p.ParamHairSide2) * 3.8 * tipW;
        x += swayX;
        y += liftY;
        [x, y] = rotate2D(x, y, rootX, rootY, p.ParamHairSide1 * 0.05);

        const sideSign = isLeft ? 1 : -1;
        const parallaxX = 0.58 + ax * sideSign * 0.05;
        [x, y] = applyHeadTransform(x, y, parallaxX, 0.56, 0.048);
      } else if (id === 'hair_bangs') {
        const tipW = Math.pow(Math.max(0, (v - 0.24) / 0.76), 1.65);
        x += p.ParamHairFront * 11 * tipW;
        y -= Math.abs(p.ParamHairFront) * 2.0 * tipW;
        [x, y] = applyHeadTransform(x, y, 0.62, 0.58, 0.048);
      }

      dst[i] = x;
      dst[i + 1] = y;
    }

    return { opacity, ledGlow, cheekBlush, sparkleBoost };
  }

  private drawPartMesh(
    part: LoadedPart,
    opacity: number,
    ledGlow: number,
    cheekBlush: number,
    sparkleBoost: number,
    mode: 0 | 1 | 2 | 3,
    offsetX = 0,
    offsetY = 0
  ): void {
    const gl = this.gl;

    gl.bindBuffer(gl.ARRAY_BUFFER, part.vertexBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, part.deformedPositions);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, part.uvBuffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, part.texture);
    gl.uniform1i(this.uTex, 0);
    gl.uniform2f(this.uOffsetPx, offsetX, offsetY);
    gl.uniform1f(this.uOpacity, opacity);
    gl.uniform1f(this.uAlphaCutoff, 0.32);
    gl.uniform1f(this.uLedGlow, ledGlow);
    gl.uniform1f(this.uCheekBlush, cheekBlush);
    gl.uniform1f(this.uSparkleBoost, sparkleBoost);
    gl.uniform1i(this.uMode, mode);

    if (mode === 1) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.wireIndexBuffer);
      gl.drawElements(gl.LINES, part.wireIndexCount, gl.UNSIGNED_SHORT, 0);
    } else {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.indexBuffer);
      gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_SHORT, 0);
    }
  }

  public render(params: ParamValues, options: RenderOptions): void {
    const gl = this.gl;
    const manifest = this.manifest;
    if (!manifest || this.parts.length === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const displayH = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== displayW || this.canvas.height !== displayH) {
      this.canvas.width = displayW;
      this.canvas.height = displayH;
    }

    gl.viewport(0, 0, displayW, displayH);
    gl.clearStencil(0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.uniform2f(this.uCanvasSize, manifest.canvasWidth, manifest.canvasHeight);
    gl.uniform2f(this.uViewportSize, displayW, displayH);
    gl.uniform1f(this.uZoom, options.zoom);
    gl.uniform2f(this.uPan, options.panX, options.panY);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const timeSec = performance.now() / 1000;
    const renderDt =
      this.lastRenderTimeSec < 0
        ? 0.016
        : Math.min(0.05, Math.max(0.001, timeSec - this.lastRenderTimeSec));
    this.lastRenderTimeSec = timeSec;
    const smileAvg = Math.max(0, Math.min(1, (params.ParamEyeLSmile + params.ParamEyeRSmile) * 0.5));
    this.tailPhase += renderDt * (2.2 + smileAvg * 1.15);

    const states = new Map<
      string,
      { opacity: number; ledGlow: number; cheekBlush: number; sparkleBoost: number }
    >();
    for (const part of this.parts) {
      states.set(part.meta.id, this.deformPart(part, params, manifest, timeSec));
    }

    const axNorm = params.ParamAngleX / 30;
    const bangsPart = this.partMap.get('hair_bangs');

    for (const part of this.parts) {
      if (!part.meta.visible) continue;
      const st = states.get(part.meta.id)!;
      if (st.opacity <= 0.004) continue;

      if (part.meta.clipBy) {
        const maskPart = this.partMap.get(part.meta.clipBy);
        const maskState = maskPart ? states.get(maskPart.meta.id) : null;
        if (maskPart && maskPart.meta.visible && maskState && maskState.opacity > 0.01) {
          gl.enable(gl.STENCIL_TEST);
          gl.clear(gl.STENCIL_BUFFER_BIT);
          gl.colorMask(false, false, false, false);
          gl.stencilFunc(gl.ALWAYS, 1, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
          this.drawPartMesh(maskPart, 1, 0, 0, 0, 2);

          gl.colorMask(true, true, true, true);
          gl.stencilFunc(gl.EQUAL, 1, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          this.drawPartMesh(part, st.opacity, st.ledGlow, st.cheekBlush, st.sparkleBoost, 0);
          gl.disable(gl.STENCIL_TEST);
        }
      } else {
        this.drawPartMesh(part, st.opacity, st.ledGlow, st.cheekBlush, st.sparkleBoost, 0);
      }

      // Anime Pass 1: Dynamic Forehead Cast Shadow from Bangs (clipped strictly inside face_base!)
      if (part.meta.id === 'face_base' && bangsPart && bangsPart.meta.visible) {
        gl.enable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        this.drawPartMesh(part, 1, 0, 0, 0, 2);

        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        this.drawPartMesh(bangsPart, 0.2 * bangsPart.meta.opacity, 0, 0, 0, 3, -axNorm * 4.5, 11);
        gl.disable(gl.STENCIL_TEST);
      }

      // Anime Pass 2: Translucent "透眉 & 透眼" Over-Bangs Pass (clipped strictly inside hair_bangs!)
      // Gives authentic Japanese anime expressiveness: eyebrows & upper lash silhouettes softly peek through bangs!
      if (part.meta.id === 'hair_bangs') {
        gl.enable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        this.drawPartMesh(part, 1, 0, 0, 0, 2);

        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.EQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);

        // Subtle upper eyelashes & eyelid crease peeking through lower bang tips (26% translucency)
        const lashThroughIds = [
          'eye_R_lashes_upper',
          'eye_L_lashes_upper',
          'eye_R_crease',
          'eye_L_crease',
          'eye_R_closed',
          'eye_L_closed',
        ];
        for (const tid of lashThroughIds) {
          const tp = this.partMap.get(tid);
          const tst = tp ? states.get(tid) : null;
          if (tp && tp.meta.visible && tst && tst.opacity > 0.02) {
            this.drawPartMesh(tp, tst.opacity * 0.28, 0, 0, 0, 0);
          }
        }

        // Anime "透眉" eyebrows visibly peeking through bangs (68% crisp translucency)
        for (const bid of ['brow_R', 'brow_L']) {
          const bp = this.partMap.get(bid);
          const bst = bp ? states.get(bid) : null;
          if (bp && bp.meta.visible && bst && bst.opacity > 0.02) {
            this.drawPartMesh(bp, bst.opacity * 0.68, 0, 0, 0, 0);
          }
        }

        gl.disable(gl.STENCIL_TEST);
      }
    }

    if (options.showMeshWireframe) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      for (const part of this.parts) {
        if (!part.meta.visible) continue;
        const st = states.get(part.meta.id)!;
        if (st.opacity <= 0.05) continue;
        this.drawPartMesh(part, 0.45, 0, 0, 0, 1);
      }
    }
  }

  public captureSnapshot(): string {
    return this.canvas.toDataURL('image/png');
  }

  public dispose(): void {
    this.disposed = true;
    const gl = this.gl;
    for (const p of this.parts) {
      gl.deleteTexture(p.texture);
      gl.deleteBuffer(p.vertexBuffer);
      gl.deleteBuffer(p.uvBuffer);
      gl.deleteBuffer(p.indexBuffer);
      gl.deleteBuffer(p.wireIndexBuffer);
    }
    gl.deleteProgram(this.program);
  }
}
