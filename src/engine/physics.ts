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
    { length: 0.9, reaction: 0.65, damping: 7.8, stiffness: 44, scale: 0.92 },
  ]);

  private hairSideChain = new MultiPendulumChain([
    { length: 1.0, reaction: 0.72, damping: 7.0, stiffness: 40, scale: 0.82 },
    { length: 1.25, reaction: 0.82, damping: 5.8, stiffness: 32, scale: 1.0 },
  ]);

  private hairBackChain = new MultiPendulumChain([
    { length: 1.15, reaction: 0.68, damping: 6.4, stiffness: 34, scale: 0.82 },
    { length: 1.45, reaction: 0.80, damping: 5.2, stiffness: 28, scale: 1.0 },
  ]);

  private ahogeChain = new MultiPendulumChain([
    { length: 0.8, reaction: 0.85, damping: 7.4, stiffness: 52, scale: 0.92 },
  ]);

  private catEarChain = new MultiPendulumChain([
    { length: 0.78, reaction: 0.78, damping: 8.2, stiffness: 58, scale: 0.88 },
  ]);

  private eyeJellyXChain = new MultiPendulumChain([
    { length: 0.72, reaction: 0.82, damping: 8.5, stiffness: 64, scale: 0.85 },
  ]);

  private eyeJellyYChain = new MultiPendulumChain([
    { length: 0.72, reaction: 0.86, damping: 8.5, stiffness: 66, scale: 0.85 },
  ]);

  private lashWiggleChain = new MultiPendulumChain([
    { length: 0.68, reaction: 0.78, damping: 9.2, stiffness: 72, scale: 0.82 },
  ]);

  private skirtChain = new MultiPendulumChain([
    { length: 1.4, reaction: 0.72, damping: 6.2, stiffness: 30, scale: 0.92 },
  ]);

  private ribbonChain = new MultiPendulumChain([
    { length: 1.15, reaction: 0.80, damping: 5.8, stiffness: 32, scale: 0.82 },
    { length: 1.4, reaction: 0.90, damping: 4.8, stiffness: 26, scale: 1.0 },
  ]);

  private prevAngleX = 0;
  private prevAngleY = 0;
  private prevAngleZ = 0;
  private prevBodyX = 0;
  private prevBodyZ = 0;
  private prevGazeX = 0;
  private prevGazeY = 0;
  private prevEyeOpen = 1;
  private hasPrev = false;

  // Low-pass filtered velocities so single-frame jumps or low FPS never inject noise spikes
  private sVx = 0;
  private sVy = 0;
  private sVz = 0;
  private sVbx = 0;
  private sVbz = 0;
  private sVgx = 0;
  private sVgy = 0;
  private sVEye = 0;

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
    this.sVx = this.sVy = this.sVz = this.sVbx = this.sVbz = this.sVgx = this.sVgy = this.sVEye = 0;
    this.hasPrev = false;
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

    // 2. Iridescent Star Hairpin subtle alive pulse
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

    const avgEyeOpen = (out.ParamEyeLOpen + out.ParamEyeROpen) * 0.5;
    if (!this.hasPrev) {
      this.prevAngleX = out.ParamAngleX;
      this.prevAngleY = out.ParamAngleY;
      this.prevAngleZ = out.ParamAngleZ;
      this.prevBodyX = out.ParamBodyAngleX;
      this.prevBodyZ = out.ParamBodyAngleZ;
      this.prevGazeX = out.ParamEyeBallX;
      this.prevGazeY = out.ParamEyeBallY;
      this.prevEyeOpen = avgEyeOpen;
      this.hasPrev = true;
    }

    // 4. Multi-Stage Coupled Pendulum Physics3 Simulation (sub-stepped & velocity-smoothed)
    if (config.enabled) {
      const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
      const vAlpha = 1 - Math.exp(-15 * dt);

      const rawVx = clamp((out.ParamAngleX - this.prevAngleX) / dt, 140);
      const rawVy = clamp((out.ParamAngleY - this.prevAngleY) / dt, 140);
      const rawVz = clamp((out.ParamAngleZ - this.prevAngleZ) / dt, 120);
      const rawVbx = clamp((out.ParamBodyAngleX - this.prevBodyX) / dt, 90);
      const rawVbz = clamp((out.ParamBodyAngleZ - this.prevBodyZ) / dt, 90);
      const rawVgx = clamp((out.ParamEyeBallX - this.prevGazeX) / dt, 8);
      const rawVgy = clamp((out.ParamEyeBallY - this.prevGazeY) / dt, 8);
      const rawVEye = clamp((avgEyeOpen - this.prevEyeOpen) / dt, 8);

      this.sVx += (rawVx - this.sVx) * vAlpha;
      this.sVy += (rawVy - this.sVy) * vAlpha;
      this.sVz += (rawVz - this.sVz) * vAlpha;
      this.sVbx += (rawVbx - this.sVbx) * vAlpha;
      this.sVbz += (rawVbz - this.sVbz) * vAlpha;
      this.sVgx += (rawVgx - this.sVgx) * vAlpha;
      this.sVgy += (rawVgy - this.sVgy) * vAlpha;
      this.sVEye += (rawVEye - this.sVEye) * vAlpha;

      const kMult = config.hairStiffness;
      const dMult = Math.max(0.75, config.hairDamping);
      const clothMult = config.clothIntensity;
      const jellyMult = config.eyeJellyIntensity;

      const breeze1 = Math.sin(this.elapsed * 1.45) * 0.032 + Math.sin(this.elapsed * 2.5) * 0.010;
      const breeze2 = Math.sin(this.elapsed * 1.15 + 0.8) * 0.038;

      const headGravityTilt = (-out.ParamAngleZ / 30) * 0.58 + (-out.ParamBodyAngleZ / 15) * 0.28;
      const hairImpulse = (-this.sVx * 0.010 - this.sVz * 0.015 - this.sVbz * 0.020) * 10;

      // Front Bangs
      const [hf] = this.hairFrontChain.step(
        dt,
        headGravityTilt * 0.55 + breeze1 * 0.65,
        hairImpulse * 0.72,
        kMult,
        dMult
      );
      out.ParamHairFront = hf;

      // Side Hair 2-Stage Coupled Chain
      const [hs1, hs2] = this.hairSideChain.step(
        dt,
        headGravityTilt * 0.85 + breeze1,
        hairImpulse * 0.92,
        kMult,
        dMult
      );
      out.ParamHairSide1 = hs1;
      out.ParamHairSide2 = hs2;

      // Back Hair 2-Stage Coupled Chain
      const [hb1, hb2] = this.hairBackChain.step(
        dt,
        headGravityTilt * 0.80 - (out.ParamAngleX / 30) * 0.18 + breeze2,
        hairImpulse * 0.82,
        kMult,
        dMult
      );
      out.ParamHairBack1 = hb1;
      out.ParamHairBack2 = hb2;

      // Star Hairpin micro-spring
      const happyPerk = ((out.ParamEyeLSmile + out.ParamEyeRSmile) * 0.5) * 0.14;
      const ahogeImpulse = (-this.sVx * 0.012 - this.sVz * 0.018 + this.sVy * 0.012) * 10;
      const [ahogeOut] = this.ahogeChain.step(
        dt,
        headGravityTilt * 0.55 + breeze1 * 1.1 + happyPerk,
        ahogeImpulse,
        kMult,
        dMult
      );
      out.ParamAhoge = ahogeOut;

      // Plush Cat Ears spring
      const earImpulse = (-this.sVy * 0.018 + Math.abs(this.sVz) * 0.008) * 10 * config.earBounce;
      const earTarget = (out.ParamBreath - 0.5) * 0.10 * config.earBounce;
      const [earOut] = this.catEarChain.step(dt, earTarget, earImpulse, kMult, dMult);
      out.ParamCatEarBounce = earOut;

      // Eye Jelly 2D Liquid Wobble
      const jellyImpulseX = (-this.sVgx * 0.65 - this.sVx * 0.009 - this.sVz * 0.010) * 10 * jellyMult;
      const jellyImpulseY = (-this.sVgy * 0.65 + this.sVy * 0.010 + this.sVEye * 0.35) * 10 * jellyMult;
      const [ejX] = this.eyeJellyXChain.step(dt, 0, jellyImpulseX, 1.0, 1.0);
      const [ejY] = this.eyeJellyYChain.step(dt, 0, jellyImpulseY, 1.0, 1.0);
      out.ParamEyeJellyX = ejX;
      out.ParamEyeJellyY = ejY;

      // Outer Eyelash Tip Micro-Wiggle
      const lashImpulse = (this.sVEye * 0.42 - this.sVz * 0.010) * 9 * jellyMult;
      const [lashOut] = this.lashWiggleChain.step(dt, 0, lashImpulse, 1.0, 1.0);
      out.ParamLashWiggle = lashOut;

      // Pleated Skirt & Cape Cloth Sway
      const bodyGravityTilt = (-out.ParamBodyAngleZ / 12) * 0.72 + (-out.ParamBodyAngleX / 15) * 0.22;
      const clothImpulse = (-this.sVbx * 0.024 - this.sVbz * 0.032 - this.sVx * 0.005) * 10 * clothMult;
      const [skirtOut] = this.skirtChain.step(
        dt,
        (bodyGravityTilt + breeze2 * 0.55) * clothMult,
        clothImpulse,
        kMult * 0.9,
        dMult
      );
      out.ParamSkirtSway = skirtOut;

      // Dangling Star Charm Chain & Fluffy Tail Sway
      const [, ribTip] = this.ribbonChain.step(
        dt,
        (bodyGravityTilt * 0.95 + breeze1 * 0.95) * clothMult,
        clothImpulse * 1.10,
        kMult * 0.85,
        dMult * 0.95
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
