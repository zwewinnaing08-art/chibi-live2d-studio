import React from 'react';
import {
  Crosshair,
  FlipHorizontal2,
  Mic,
  MicOff,
  Smile,
  Video,
  VideoOff,
  AlertCircle,
  CheckCircle2,
  Shield,
  Eye,
} from 'lucide-react';
import {
  EXPRESSION_PRESETS,
  VOWEL_PRESETS,
  type FaceTrackingConfig,
  type TrackingTelemetry,
  type VowelPreset,
} from '../types/live2d';
import { StudioSlider } from './StudioSlider';
import { useI18n } from '../i18n/translations';

interface TrackingDockProps {
  activeExpressionId: string;
  onSelectExpression: (id: string) => void;
  activeVowelId: VowelPreset['id'] | null;
  onSelectVowel: (vowel: VowelPreset) => void;
  trackingConfig: FaceTrackingConfig;
  onChangeTrackingConfig: (patch: Partial<FaceTrackingConfig>) => void;
  telemetry: TrackingTelemetry;
  cameraStarting: boolean;
  onToggleCamera: () => void;
  onCalibrate: () => void;
  onToggleAudioLipSync: () => void;
  audioActive: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export const TrackingDock: React.FC<TrackingDockProps> = ({
  activeExpressionId,
  onSelectExpression,
  activeVowelId,
  onSelectVowel,
  trackingConfig,
  onChangeTrackingConfig,
  telemetry,
  cameraStarting,
  onToggleCamera,
  onCalibrate,
  onToggleAudioLipSync,
  audioActive,
  videoRef,
  overlayCanvasRef,
}) => {
  const { t } = useI18n();
  return (
    <aside className="fixed top-[76px] bottom-3 left-3 z-20 w-[264px] flex flex-col gap-2.5 pointer-events-none">
      {/* Section 1: Clean Expressions & AIUEO Vowels */}
      <section className="pointer-events-auto rounded-[20px] hig-material p-3 flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5">
          <Smile className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          <h2 className="text-[12.5px] font-semibold tracking-[-0.01em]">{t.expressions}</h2>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {EXPRESSION_PRESETS.map((preset) => {
            const active = activeExpressionId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectExpression(preset.id)}
                className="md3-interactive h-8 px-2.5 rounded-[11px] text-[12px] font-medium cursor-pointer flex items-center justify-center truncate"
                style={{
                  background: active
                    ? 'var(--md-sys-color-primary-container)'
                    : 'var(--md-sys-color-surface-container)',
                  color: active
                    ? 'var(--md-sys-color-on-primary-container)'
                    : 'var(--md-sys-color-on-surface)',
                  border: active
                    ? '1px solid var(--md-sys-color-primary)'
                    : '1px solid var(--md-sys-color-outline-variant)',
                }}
              >
                {t.exprNames[preset.id] ?? preset.nameZh}
              </button>
            );
          })}
        </div>

        {/* AIUEO Vowel Quick Row */}
        <div
          className="pt-2 border-t flex flex-col gap-1.5"
          style={{ borderColor: 'var(--hig-separator)' }}
        >
          <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
            {t.vowels}
          </span>
          <div className="grid grid-cols-6 gap-1">
            {VOWEL_PRESETS.map((v) => {
              const active = activeVowelId === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onSelectVowel(v)}
                  className="md3-interactive h-8 rounded-[10px] text-[11px] font-semibold flex items-center justify-center cursor-pointer truncate px-0.5"
                  style={{
                    background: active
                      ? 'var(--md-sys-color-secondary-container)'
                      : 'var(--md-sys-color-surface-container)',
                    color: active
                      ? 'var(--md-sys-color-on-secondary-container)'
                      : 'var(--md-sys-color-on-surface)',
                    border: active
                      ? '1px solid var(--md-sys-color-secondary)'
                      : '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  {v.id === 'REST' ? t.vowelRest : v.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 2: Face Capture & Privacy Mode */}
      <section className="pointer-events-auto flex-1 min-h-0 rounded-[20px] hig-material p-3 flex flex-col gap-2 overflow-y-auto studio-scroll">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
            <h2 className="text-[12.5px] font-semibold tracking-[-0.01em]">{t.tracking}</h2>
          </div>

          <div className="flex items-center gap-1.5">
            {telemetry.active && (
              <span
                className="font-mono-num text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1"
                style={{
                  background: telemetry.faceDetected
                    ? 'var(--md-sys-color-tertiary-container)'
                    : 'var(--md-sys-color-error-container)',
                  color: telemetry.faceDetected
                    ? 'var(--md-sys-color-on-tertiary-container)'
                    : 'var(--md-sys-color-on-error-container)',
                }}
              >
                {telemetry.faceDetected ? (
                  <>
                    <CheckCircle2 className="w-3 h-3" />
                    {telemetry.fps > 0 ? `${telemetry.fps} FPS` : t.captured}
                  </>
                ) : (
                  t.waitingFace
                )}
              </span>
            )}
          </div>
        </div>

        {/* Camera / Privacy Landmarks Viewport */}
        <div
          className="relative w-full aspect-[16/10] rounded-[13px] overflow-hidden shrink-0"
          style={{
            background:
              telemetry.active && trackingConfig.privacyMode
                ? 'radial-gradient(circle at 50% 45%, #162238 0%, #0a101c 100%)'
                : 'var(--md-sys-color-surface-container-highest)',
            border: '1px solid var(--md-sys-color-outline-variant)',
          }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover transition-opacity duration-200"
            style={{
              transform: trackingConfig.mirror ? 'scaleX(-1)' : 'none',
              opacity: telemetry.active && !trackingConfig.privacyMode ? 1 : 0,
            }}
          />
          <canvas
            ref={overlayCanvasRef}
            width={320}
            height={200}
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{
              transform: trackingConfig.mirror ? 'scaleX(-1)' : 'none',
              opacity:
                telemetry.active && (trackingConfig.showLandmarks || trackingConfig.privacyMode)
                  ? 1
                  : 0,
            }}
          />

          {/* Privacy Mode Indicator Pill inside preview */}
          {telemetry.active && trackingConfig.privacyMode && (
            <div
              className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-medium flex items-center gap-1 pointer-events-none"
              style={{
                background: 'rgba(15, 23, 42, 0.72)',
                color: '#76CCF8',
                border: '1px solid rgba(118, 204, 248, 0.28)',
              }}
            >
              <Shield className="w-2.5 h-2.5" />
              <span>{t.privacyLandmarksOnly}</span>
            </div>
          )}

          {!telemetry.active && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
              <VideoOff className="w-4 h-4 text-[var(--md-sys-color-on-surface-variant)] opacity-70" />
              <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                {t.cameraOff}
              </span>
            </div>
          )}
        </div>

        {telemetry.error && (
          <div
            className="flex items-start gap-1.5 p-2 rounded-[11px] text-[11px] leading-snug"
            style={{
              background: 'var(--md-sys-color-error-container)',
              color: 'var(--md-sys-color-on-error-container)',
            }}
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{telemetry.error}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onToggleCamera}
          disabled={cameraStarting}
          className="md3-interactive w-full h-8.5 rounded-full text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          style={{
            background: telemetry.active
              ? 'var(--md-sys-color-error-container)'
              : 'var(--md-sys-color-primary)',
            color: telemetry.active
              ? 'var(--md-sys-color-on-error-container)'
              : 'var(--md-sys-color-on-primary)',
            opacity: cameraStarting ? 0.7 : 1,
          }}
        >
          {telemetry.active ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
          <span>
            {cameraStarting ? t.startingCamera : telemetry.active ? t.stopTracking : t.startTracking}
          </span>
        </button>

        {/* 4-Button Utility Row: Privacy / Calibrate / Mirror / Audio */}
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() =>
              onChangeTrackingConfig({ privacyMode: !trackingConfig.privacyMode })
            }
            className="md3-interactive flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[11px] text-[10px] font-medium cursor-pointer"
            style={{
              background: trackingConfig.privacyMode
                ? 'var(--md-sys-color-primary-container)'
                : 'var(--md-sys-color-surface-container)',
              color: trackingConfig.privacyMode
                ? 'var(--md-sys-color-on-primary-container)'
                : 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
            title={t.privacyLandmarksOnly}
          >
            <Shield className="w-3.5 h-3.5" />
            <span className="truncate max-w-full px-0.5">{t.privacy}</span>
          </button>

          <button
            type="button"
            onClick={onCalibrate}
            disabled={!telemetry.active}
            className="md3-interactive flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[11px] text-[10px] font-medium cursor-pointer disabled:opacity-40"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="truncate max-w-full px-0.5">{t.calibrate}</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTrackingConfig({ mirror: !trackingConfig.mirror })}
            className="md3-interactive flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[11px] text-[10px] font-medium cursor-pointer"
            style={{
              background: trackingConfig.mirror
                ? 'var(--md-sys-color-secondary-container)'
                : 'var(--md-sys-color-surface-container)',
              color: trackingConfig.mirror
                ? 'var(--md-sys-color-on-secondary-container)'
                : 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            <span className="truncate max-w-full px-0.5">{t.mirror}</span>
          </button>

          <button
            type="button"
            onClick={onToggleAudioLipSync}
            className="md3-interactive flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[11px] text-[10px] font-medium cursor-pointer"
            style={{
              background: audioActive
                ? 'var(--md-sys-color-tertiary-container)'
                : 'var(--md-sys-color-surface-container)',
              color: audioActive
                ? 'var(--md-sys-color-on-tertiary-container)'
                : 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            {audioActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            <span className="truncate max-w-full px-0.5">{t.audioLipSync}</span>
          </button>
        </div>

        {telemetry.active && (
          <div
            className="grid grid-cols-3 gap-1 p-1.5 rounded-[11px] text-center"
            style={{ background: 'var(--md-sys-color-surface-container)' }}
          >
            <div>
              <div className="text-[9px] text-[var(--md-sys-color-on-surface-variant)]">YAW</div>
              <div className="font-mono-num text-[11px] font-semibold">
                {telemetry.headYaw.toFixed(1)}°
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[var(--md-sys-color-on-surface-variant)]">PITCH</div>
              <div className="font-mono-num text-[11px] font-semibold">
                {telemetry.headPitch.toFixed(1)}°
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[var(--md-sys-color-on-surface-variant)]">ROLL</div>
              <div className="font-mono-num text-[11px] font-semibold">
                {telemetry.headRoll.toFixed(1)}°
              </div>
            </div>
          </div>
        )}

        <div
          className="pt-1.5 border-t flex flex-col gap-0.5"
          style={{ borderColor: 'var(--hig-separator)' }}
        >
          <div className="flex items-center justify-between mb-0.5">
            <span className="text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
              {t.sensitivity}
            </span>
            {!trackingConfig.privacyMode && (
              <button
                type="button"
                onClick={() =>
                  onChangeTrackingConfig({ showLandmarks: !trackingConfig.showLandmarks })
                }
                className="flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-md cursor-pointer"
                style={{
                  background: trackingConfig.showLandmarks
                    ? 'var(--md-sys-color-primary-container)'
                    : 'var(--md-sys-color-surface-container)',
                  color: trackingConfig.showLandmarks
                    ? 'var(--md-sys-color-on-primary-container)'
                    : 'var(--md-sys-color-on-surface-variant)',
                }}
              >
                <Eye className="w-3 h-3" />
                <span>{t.landmarks}</span>
              </button>
            )}
          </div>

          <StudioSlider
            label={t.smoothing}
            value={trackingConfig.smoothing}
            min={0.05}
            max={0.85}
            step={0.02}
            defaultValue={0.35}
            onChange={(v) => onChangeTrackingConfig({ smoothing: v })}
          />
          <StudioSlider
            label={t.headGain}
            value={trackingConfig.headSensitivity}
            min={0.5}
            max={2.0}
            step={0.05}
            defaultValue={1.15}
            onChange={(v) => onChangeTrackingConfig({ headSensitivity: v })}
          />
          <StudioSlider
            label={t.exprGain}
            value={trackingConfig.mouthSensitivity}
            min={0.5}
            max={2.0}
            step={0.05}
            defaultValue={1.15}
            onChange={(v) => onChangeTrackingConfig({ mouthSensitivity: v, eyeSensitivity: v })}
          />
        </div>
      </section>
    </aside>
  );
};
