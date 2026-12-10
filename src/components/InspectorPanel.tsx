import React, { useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Layers,
  RotateCcw,
  Sliders,
  Wind,
  ChevronDown,
  ChevronRight,
  ZoomIn,
} from 'lucide-react';
import {
  PARAM_DEFINITIONS,
  type Live2DPartMeta,
  type ParamGroupId,
  type ParamId,
  type ParamValues,
  type PhysicsConfig,
  type RigManifest,
} from '../types/live2d';
import { StudioSlider } from './StudioSlider';
import { useI18n } from '../i18n/translations';
import { PartPreviewModal } from './PartPreviewModal';

type InspectorTab = 'params' | 'parts' | 'physics';
type PartFilter = 'all' | 'face' | 'hair' | 'body' | 'accessory';

interface InspectorPanelProps {
  params: ParamValues;
  onChangeParam: (id: ParamId, value: number) => void;
  onResetParams: () => void;
  manifest: RigManifest | null;
  partStates: Record<string, { visible: boolean; opacity: number }>;
  onChangePartState: (id: string, patch: { visible?: boolean; opacity?: number }) => void;
  physicsConfig: PhysicsConfig;
  onChangePhysics: (patch: Partial<PhysicsConfig>) => void;
  onExportRigJson: () => void;
}

const PARAM_GROUPS: Array<{ id: ParamGroupId; title: string }> = [
  { id: 'head', title: '头部' },
  { id: 'eyes', title: '眼部' },
  { id: 'mouth', title: '口部' },
  { id: 'brows', title: '眉毛' },
  { id: 'body', title: '身体' },
  { id: 'physics', title: '物理输出' },
];

const PART_FILTERS: Array<{ id: PartFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'face', label: '面部' },
  { id: 'hair', label: '头发' },
  { id: 'body', label: '身体' },
  { id: 'accessory', label: '配饰' },
];

function cleanPartLabel(nameZh: string): string {
  return nameZh.replace(/（[^）]*）/g, '').trim();
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  params,
  onChangeParam,
  onResetParams,
  manifest,
  partStates,
  onChangePartState,
  physicsConfig,
  onChangePhysics,
  onExportRigJson,
}) => {
  const { t, getPartLabel } = useI18n();
  const [tab, setTab] = useState<InspectorTab>('params');
  const [partFilter, setPartFilter] = useState<PartFilter>('all');
  const [previewPartId, setPreviewPartId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
    brows: true,
    physics: true,
  });

  const toggleGroup = (id: string) =>
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));

  const sortedParts: Live2DPartMeta[] = manifest
    ? [...manifest.parts]
        .sort((a, b) => b.zIndex - a.zIndex)
        .filter((p) => {
          if (partFilter === 'all') return true;
          if (partFilter === 'face') return p.group === 'face' || p.group === 'head';
          return p.group === partFilter;
        })
    : [];

  return (
    <>
    <aside className="fixed top-[76px] bottom-3 right-3 z-20 w-[308px] rounded-[20px] hig-material flex flex-col overflow-hidden">
      {/* Segmented Inspector Tabs */}
      <div
        className="p-2 border-b flex items-center gap-1"
        style={{ borderColor: 'var(--hig-separator)' }}
      >
        {(
          [
            { id: 'params', label: t.tabParams, icon: <Sliders className="w-3.5 h-3.5" /> },
            { id: 'parts', label: t.tabParts, icon: <Layers className="w-3.5 h-3.5" /> },
            { id: 'physics', label: t.tabPhysics, icon: <Wind className="w-3.5 h-3.5" /> },
          ] as const
        ).map((tItem) => {
          const active = tab === tItem.id;
          return (
            <button
              key={tItem.id}
              type="button"
              onClick={() => setTab(tItem.id)}
              className="md3-interactive flex-1 h-8 rounded-full text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                background: active
                  ? 'var(--md-sys-color-primary-container)'
                  : 'transparent',
                color: active
                  ? 'var(--md-sys-color-on-primary-container)'
                  : 'var(--md-sys-color-on-surface-variant)',
              }}
            >
              {tItem.icon}
              <span>{tItem.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto studio-scroll p-3">
        {tab === 'params' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                {t.doubleClickReset}
              </span>
              <button
                type="button"
                onClick={onResetParams}
                className="md3-interactive flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer shrink-0"
                style={{
                  background: 'var(--md-sys-color-surface-container-high)',
                  color: 'var(--md-sys-color-on-surface)',
                }}
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t.reset}</span>
              </button>
            </div>

            {PARAM_GROUPS.map((group) => {
              const items = PARAM_DEFINITIONS.filter((d) => d.group === group.id);
              const isCollapsed = !!collapsed[group.id];
              return (
                <div
                  key={group.id}
                  className="rounded-[14px] overflow-hidden"
                  style={{
                    background: 'var(--md-sys-color-surface-container-low)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className="w-full px-3 py-2 flex items-center justify-between text-left cursor-pointer hover:opacity-90"
                    style={{ background: 'var(--md-sys-color-surface-container)' }}
                  >
                    <span className="text-[12px] font-semibold">{t.paramGroups[group.id]}</span>
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" />
                    )}
                  </button>

                  {!isCollapsed && (
                    <div className="px-3 py-1.5 flex flex-col gap-0.5">
                      {items.map((def) => (
                        <StudioSlider
                          key={def.id}
                          label={t.paramLabels[def.id] ?? def.labelZh}
                          value={params[def.id]}
                          min={def.min}
                          max={def.max}
                          step={def.step}
                          defaultValue={def.defaultValue}
                          unit={def.unit}
                          readOnly={def.readOnlyPhysics}
                          onChange={(v) => onChangeParam(def.id, v)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'parts' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                {t.layersCount} ({sortedParts.length})
              </span>
              <button
                type="button"
                onClick={onExportRigJson}
                className="md3-interactive flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                style={{
                  background: 'var(--md-sys-color-primary-container)',
                  color: 'var(--md-sys-color-on-primary-container)',
                }}
              >
                <Download className="w-3 h-3" />
                <span>{t.exportJson}</span>
              </button>
            </div>

            <div className="flex items-center gap-1 flex-wrap pb-0.5">
              {PART_FILTERS.map((f) => {
                const active = partFilter === f.id;
                const filterLabel =
                  f.id === 'all'
                    ? t.filterAll
                    : f.id === 'face'
                      ? t.filterFace
                      : f.id === 'hair'
                        ? t.filterHair
                        : f.id === 'body'
                          ? t.filterBody
                          : t.filterAccessory;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPartFilter(f.id)}
                    className="md3-interactive px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                    style={{
                      background: active
                        ? 'var(--md-sys-color-secondary-container)'
                        : 'var(--md-sys-color-surface-container)',
                      color: active
                        ? 'var(--md-sys-color-on-secondary-container)'
                        : 'var(--md-sys-color-on-surface-variant)',
                      border: '1px solid var(--md-sys-color-outline-variant)',
                    }}
                  >
                    {filterLabel}
                  </button>
                );
              })}
            </div>

            {sortedParts.map((part) => {
              const st = partStates[part.id] ?? { visible: true, opacity: 1 };
              return (
                <div
                  key={part.id}
                  className="p-2 rounded-[13px] flex flex-col gap-1.5 transition-opacity"
                  style={{
                    background: 'var(--md-sys-color-surface-container-low)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                    opacity: st.visible ? 1 : 0.55,
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPreviewPartId(part.id)}
                      title={t.previewLayer}
                      className="group relative w-9 h-9 rounded-[9px] checker-backdrop overflow-hidden flex items-center justify-center shrink-0 cursor-pointer"
                      style={{ border: '1px solid var(--md-sys-color-outline-variant)' }}
                    >
                      <img
                        src={part.src}
                        alt={getPartLabel(part)}
                        loading="lazy"
                        className="max-w-full max-h-full object-contain transition-transform group-hover:scale-110"
                      />
                    </button>
                    <div
                      onClick={() => setPreviewPartId(part.id)}
                      className="flex-1 min-w-0 cursor-pointer"
                      title={t.previewLayer}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12px] font-medium truncate">
                          {getPartLabel(part)}
                        </span>
                        <span className="font-mono-num text-[10px] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                          Z{part.zIndex}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
                        <span className="font-mono-num">
                          {part.meshCols}×{part.meshRows}
                        </span>
                        {part.clipBy && <span>· {t.maskBadge}</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewPartId(part.id)}
                      aria-label={t.previewLayer}
                      title={t.previewLayer}
                      className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer shrink-0"
                      style={{
                        background: 'var(--md-sys-color-surface-container)',
                        color: 'var(--md-sys-color-on-surface-variant)',
                      }}
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangePartState(part.id, { visible: !st.visible })}
                      className="md3-interactive w-7.5 h-7.5 rounded-full flex items-center justify-center cursor-pointer"
                      style={{
                        background: st.visible
                          ? 'var(--md-sys-color-surface-container-high)'
                          : 'transparent',
                        color: st.visible
                          ? 'var(--md-sys-color-on-surface)'
                          : 'var(--md-sys-color-outline)',
                      }}
                    >
                      {st.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {st.visible && (
                    <div className="flex items-center gap-2 pl-1">
                      <input
                        type="range"
                        className="studio-slider"
                        min={0}
                        max={1}
                        step={0.02}
                        value={st.opacity}
                        onChange={(e) =>
                          onChangePartState(part.id, { opacity: parseFloat(e.target.value) })
                        }
                      />
                      <span className="font-mono-num text-[10px] w-8 text-right text-[var(--md-sys-color-on-surface-variant)]">
                        {Math.round(st.opacity * 100)}%
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'physics' && (
          <div className="flex flex-col gap-2.5">
            <div
              className="rounded-[14px] overflow-hidden divide-y"
              style={{
                background: 'var(--md-sys-color-surface-container-low)',
                border: '1px solid var(--md-sys-color-outline-variant)',
                borderColor: 'var(--md-sys-color-outline-variant)',
              }}
            >
              {(
                [
                  { key: 'enabled', title: t.physicsEngine },
                  { key: 'breathEnabled', title: t.autoBreath },
                  { key: 'autoBlink', title: t.autoBlink },
                  { key: 'ledPulse', title: t.ledGlow },
                ] as const
              ).map((item) => {
                const on = physicsConfig[item.key];
                return (
                  <div
                    key={item.key}
                    className="px-3 py-2.5 flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--hig-separator)' }}
                  >
                    <span className="text-[12px] font-medium">{item.title}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      onClick={() => onChangePhysics({ [item.key]: !on })}
                      className="relative w-10 h-5.5 rounded-full transition-colors cursor-pointer shrink-0"
                      style={{
                        background: on
                          ? 'var(--md-sys-color-primary)'
                          : 'var(--md-sys-color-surface-container-highest)',
                      }}
                    >
                      <span
                        className="absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-transform"
                        style={{
                          transform: on ? 'translateX(18px)' : 'translateX(0)',
                        }}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            <div
              className="rounded-[14px] p-3 flex flex-col gap-0.5"
              style={{
                background: 'var(--md-sys-color-surface-container-low)',
                border: '1px solid var(--md-sys-color-outline-variant)',
              }}
            >
              <StudioSlider
                label={t.eyeJelly}
                value={physicsConfig.eyeJellyIntensity}
                min={0}
                max={2.0}
                step={0.05}
                defaultValue={1.15}
                onChange={(v) => onChangePhysics({ eyeJellyIntensity: v })}
              />
              <StudioSlider
                label={t.clothIntensity}
                value={physicsConfig.clothIntensity}
                min={0}
                max={2.0}
                step={0.05}
                defaultValue={1.15}
                onChange={(v) => onChangePhysics({ clothIntensity: v })}
              />
              <StudioSlider
                label={t.hairStiffness}
                value={physicsConfig.hairStiffness}
                min={0.2}
                max={2.0}
                step={0.05}
                defaultValue={1.0}
                onChange={(v) => onChangePhysics({ hairStiffness: v })}
              />
              <StudioSlider
                label={t.hairDamping}
                value={physicsConfig.hairDamping}
                min={0.2}
                max={1.5}
                step={0.05}
                defaultValue={0.72}
                onChange={(v) => onChangePhysics({ hairDamping: v })}
              />
              <StudioSlider
                label={t.earBounce}
                value={physicsConfig.earBounce}
                min={0}
                max={2.0}
                step={0.05}
                defaultValue={1.1}
                onChange={(v) => onChangePhysics({ earBounce: v })}
              />
              <StudioSlider
                label={t.breathSpeed}
                value={physicsConfig.breathSpeed}
                min={0.4}
                max={2.0}
                step={0.05}
                defaultValue={1.0}
                onChange={(v) => onChangePhysics({ breathSpeed: v })}
              />
              <StudioSlider
                label={t.blinkInterval}
                value={physicsConfig.blinkInterval}
                min={1.5}
                max={7.0}
                step={0.1}
                defaultValue={3.4}
                unit="s"
                onChange={(v) => onChangePhysics({ blinkInterval: v })}
              />
            </div>
          </div>
        )}
      </div>
    </aside>

    <PartPreviewModal
      parts={sortedParts}
      activePartId={previewPartId}
      onSelectPart={setPreviewPartId}
      onClose={() => setPreviewPartId(null)}
    />
    </>
  );
};
