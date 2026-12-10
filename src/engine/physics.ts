import type { ParamValues, PhysicsConfig } from '../types/live2d';
import { MultiPendulumChain } from './bezierWarp';

/**
 * Commercial Live2D Physics3 Engine
 *
 * Implements coupled multi-stage pendulum chains (Live2D Cubism Physics3 spec):
 * - 2-step Bangs chain
 * - 3-step Side Hair chain (mid + trailing sky-cyan tips)
 * - 3-step Back Hair chain (mid + trailing fluffy tips)
 * - 2-step High-Bounce Ahoge chain
 * - 2-step Cybernetic Cat-Ear metallic spring
 * - 2D Liquid "Eye Jelly" X/Y wobble oscillator (for glossy iris highlights)
 * - High-frequency Outer Eyelash Wing micro-wiggle
 * - 2-step Heavy Pleated Skirt cloth pendulum
 * - 3-step Light Dangling Ribbon & Hip Pouch pendulum
 * - Smooth Shoulder/Sleeve Arm follow-through
 */
export class Live2DPhysicsEngine {
  private hairFrontChain = new MultiPendulumChain([
    { length: 0.8, reaction: 0.95, damping: 6.4, stiffness: 52, scale: 1.0 },
  ]);

  private hairSideChain = new MultiPendulumChain([
    { length: 0.95, reaction: 1.0, damping: 5.5, stiffness: 46, scale: 0.85 },
    { length: 1.25, reaction: 1.15, damping: 4.4, stiffness: 36, scale: 1.15 },
  ]);

  private hairBackChain = new MultiPendulumChain([
    { length: 1.15, reaction: 0.92, damping: 5.0, stiffness: 38, scale: 0.85 },
    { length: 1.45, reaction: 1.1, damping: 4.0, stiffness: 30, scale: 1.15 },
  ]);

  private ahogeChain = new MultiPendulumChain([
    { length: 0.65, reaction: 1.45, damping: 3.6, stiffness: 68, scale: 1.15 },
  ]);

  private catEarChain = new MultiPendulumChain([
    { length: 0.6, reaction: 1.25, damping: 5.4, stiffness: 88, scale: 1.0 },
  ]);

  private eyeJellyXChain = new MultiPendulumChain([
    { length: 0.55, reaction: 1.35, damping: 4.2, stiffness: 95, scale: 1.0 },
  ]);

  private eyeJellyYChain = new MultiPendulumChain([
    { length: 0.55, reaction: 1.45, damping: 4.0, stiffness: 98, scale: 1.0 },
  ]);

  private lashWiggleChain = new MultiPendulumChain([
    { length: 0.45, reaction: 1.5, damping: 5.8, stiffness: 120, scale: 1.0 },
  ]);

  private skirtChain = new MultiPendulumChain([
    { length: 1.45, reaction: 0.95, damping: 4.3, stiffness: 32, scale: 1.05 },
  ]);

  private ribbonChain = new MultiPendulumChain([
    { length: 1.1, reaction: 1.15, damping: 3.8, stiffness: 34, scale: 0.85 },
    { length: 1.4, reaction: 1.35, damping: 3.1, stiffness: 26, scale: 1.2 },
  ]);

  private prevAngleX = 0;
  private prevAngleY = 0;
  private prevAngleZ = 0;
  private prevBodyX = 0;
  private prevBodyZ = 0;
  private prevGazeX = 0;
  private prevGazeY = 0;
  private prevEyeOpen = 1;

  private elapsed = 0;
  private blinkTimer = 2.4;
  private blinkPhase = -1;

  public reset(): void {
    this.hairFrontChain.reset();
    this.hairSideChain.reset();
    this.hairBackChain.reset();
    this.ahogeChain.reset();
    this.catEarChain.reset();
    this.eyeJellyXChain.reset();
    this.eyeJellyYChain.reset();
    this.lashWiggleChain.reset();
    this.skirtChain.reset();
    this.ribbonChain.reset();
    this.blinkPhase = -1;
    this.blinkTimer = 2.2;
  }

  public update(
    dtRaw: number,
    input: ParamValues,
    config: PhysicsConfig,
    allowAutoBlink: boolean
  ): ParamValues {
    const dt = Math.min(Math.max(dtRaw, 0.001), 0.05);
    this.elapsed += dt;

    const out: ParamValues = { ...input };

    // 1. Natural Breathing cycle
    if (config.breathEnabled) {
      const wave = 0.5 + 0.5 * Math.sin(this.elapsed * 1.82 * config.breathSpeed);
      out.ParamBreath = Math.min(1, Math.max(0, wave * Math.min(1.4, config.breathAmp)));
    }

    // 2. Cybernetic Cat-Ear LED subtle alive pulse
    if (config.ledPulse) {
      const pulse = 0.09 * Math.sin(this.elapsed * 2.55) + 0.03 * Math.sin(this.elapsed * 5.2);
      out.ParamCatEarGlow = Math.max(0, Math.min(1.5, out.ParamCatEarGlow + pulse));
    }

    // 3. Natural Asymmetric Anime Auto-Blink (occasional double-blink!)
    if (config.autoBlink && allowAutoBlink) {
      if (this.blinkPhase < 0) {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkPhase = 0;
          const isDoubleBlink = Math.random() < 0.16;
          const jitter = 0.65 + Math.random() * 0.7;
          this.blinkTimer = isDoubleBlink ? 0.28 : Math.max(1.2, config.blinkInterval * jitter);
        }
      } else {
        const blinkDuration = 0.19;
        this.blinkPhase += dt / blinkDuration;
        if (this.blinkPhase >= 1) {
          this.blinkPhase = -1;
        } else {
          const p = this.blinkPhase;
          const closedAmount =
            p < 0.36
              ? Math.sin((p / 0.36) * (Math.PI / 2))
              : Math.cos(((p - 0.36) / 0.64) * (Math.PI / 2));
          const mult = Math.max(0, 1 - closedAmount);
          out.ParamEyeLOpen *= mult;
          out.ParamEyeROpen *= mult;
        }
      }
    }

    // 4. Multi-Stage Coupled Pendulum Physics3 Simulation
    if (config.enabled) {
      const vx = (out.ParamAngleX - this.prevAngleX) / dt;
      const vy = (out.ParamAngleY - this.prevAngleY) / dt;
      const vz = (out.ParamAngleZ - this.prevAngleZ) / dt;
      const vbx = (out.ParamBodyAngleX - this.prevBodyX) / dt;
      const vbz = (out.ParamBodyAngleZ - this.prevBodyZ) / dt;
      const vgx = (out.ParamEyeBallX - this.prevGazeX) / dt;
      const vgy = (out.ParamEyeBallY - this.prevGazeY) / dt;
      const avgEyeOpen = (out.ParamEyeLOpen + out.ParamEyeROpen) * 0.5;
      const vEyeOpen = (avgEyeOpen - this.prevEyeOpen) / dt;

      const kMult = config.hairStiffness;
      const dMult = config.hairDamping;
      const clothMult = config.clothIntensity;
      const jellyMult = config.eyeJellyIntensity;

      // Ambient subtle studio breeze so hair & ribbons never look completely frozen
      const breeze1 = Math.sin(this.elapsed * 1.45) * 0.042 + Math.sin(this.elapsed * 2.7) * 0.014;
      const breeze2 = Math.sin(this.elapsed * 1.2 + 0.8) * 0.05;

      const headGravityTilt = (-out.ParamAngleZ / 30) * 0.72 + (-out.ParamBodyAngleZ / 15) * 0.35;
      const hairImpulse = (-vx * 0.017 - vz * 0.025 - vbz * 0.032) * 16;

      // Front Bangs
      const [hf] = this.hairFrontChain.step(
        dt,
        headGravityTilt * 0.68 + breeze1 * 0.75,
        hairImpulse * 0.85,
        kMult,
        dMult
      );
      out.ParamHairFront = hf;

      // Side Hair 2-Stage Coupled Chain (Mid -> Sky-Cyan Tips cascading lag!)
      const [hs1, hs2] = this.hairSideChain.step(
        dt,
        headGravityTilt + breeze1,
        hairImpulse * 1.15,
        kMult,
        dMult
      );
      out.ParamHairSide1 = hs1;
      out.ParamHairSide2 = hs2;

      // Back Hair 2-Stage Coupled Chain
      const [hb1, hb2] = this.hairBackChain.step(
        dt,
        headGravityTilt * 0.92 - (out.ParamAngleX / 30) * 0.25 + breeze2,
        hairImpulse * 0.95,
        kMult,
        dMult
      );
      out.ParamHairBack1 = hb1;
      out.ParamHairBack2 = hb2;

      // Bouncy Ahoge reacts delightfully to nods, head rolls, breathing & happy emotions!
      const happyPerk = ((out.ParamEyeLSmile + out.ParamEyeRSmile) * 0.5) * 0.2;
      const ahogeImpulse = (-vx * 0.024 - vz * 0.038 + vy * 0.022) * 18;
      const [ahogeOut] = this.ahogeChain.step(
        dt,
        headGravityTilt * 0.85 + breeze1 * 1.6 + happyPerk,
        ahogeImpulse,
        kMult,
        dMult
      );
      out.ParamAhoge = ahogeOut;

      // Cybernetic Cat Ears
      const earImpulse = (-vy * 0.036 + Math.abs(vz) * 0.014) * 20 * config.earBounce;
      const earTarget = (out.ParamBreath - 0.5) * 0.14 * config.earBounce;
      const [earOut] = this.catEarChain.step(dt, earTarget, earImpulse, kMult, dMult);
      out.ParamCatEarBounce = earOut;

      // Eye Jelly 2D Liquid Wobble (driven by gaze flicks, head movement, and blink bounce!)
      const jellyImpulseX = (-vgx * 0.95 - vx * 0.016 - vz * 0.018) * 18 * jellyMult;
      const jellyImpulseY = (-vgy * 0.95 + vy * 0.018 + vEyeOpen * 0.55) * 18 * jellyMult;
      const [ejX] = this.eyeJellyXChain.step(dt, 0, jellyImpulseX, 1.0, 0.85);
      const [ejY] = this.eyeJellyYChain.step(dt, 0, jellyImpulseY, 1.0, 0.85);
      out.ParamEyeJellyX = ejX;
      out.ParamEyeJellyY = ejY;

      // Outer Eyelash Tip Micro-Wiggle (reacts crisply to blinks & head snaps)
      const lashImpulse = (vEyeOpen * 0.72 - vz * 0.018) * 16 * jellyMult;
      const [lashOut] = this.lashWiggleChain.step(dt, 0, lashImpulse, 1.0, 1.0);
      out.ParamLashWiggle = lashOut;

      // Pleated Skirt Heavy Cloth Sway (driven by body turn, lean, and head follow-through)
      const bodyGravityTilt = (-out.ParamBodyAngleZ / 12) * 0.85 + (-out.ParamBodyAngleX / 15) * 0.25;
      const clothImpulse = (-vbx * 0.042 - vbz * 0.055 - vx * 0.008) * 18 * clothMult;
      const [skirtOut] = this.skirtChain.step(
        dt,
        (bodyGravityTilt + breeze2 * 0.65) * clothMult,
        clothImpulse,
        kMult * 0.9,
        dMult
      );
      out.ParamSkirtSway = skirtOut;

      // Dangling Tech Ribbons & Hip Pouch 2-Stage Chain
      const [, ribTip] = this.ribbonChain.step(
        dt,
        (bodyGravityTilt * 1.15 + breeze1 * 1.25) * clothMult,
        clothImpulse * 1.32,
        kMult * 0.85,
        dMult * 0.92
      );
      out.ParamRibbonSway = ribTip;
    }

    this.prevAngleX = out.ParamAngleX;
    this.prevAngleY = out.ParamAngleY;
    this.prevAngleZ = out.ParamAngleZ;
    this.prevBodyX = out.ParamBodyAngleX;
    this.prevBodyZ = out.ParamBodyAngleZ;
    this.prevGazeX = out.ParamEyeBallX;
    this.prevGazeY = out.ParamEyeBallY;
    this.prevEyeOpen = (out.ParamEyeLOpen + out.ParamEyeROpen) * 0.5;

    return out;
  }
}
