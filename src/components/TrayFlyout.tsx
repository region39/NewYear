import React from 'react';
import {
  Volume2,
  VolumeX,
  Snowflake,
  Sparkles,
  Monitor,
  Cpu,
  Power,
  RotateCcw,
  Target,
  Wind,
} from 'lucide-react';
import { AppSettings, GarlandMode, MonitorLayout, SnowballFrequency, ThemeId } from '../types';
import { GARLAND_PALETTES, THEMES } from '../themes';

interface TrayFlyoutProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onClearDrifts: () => void;
  onTriggerSnowball: () => void;
  onTriggerFestiveBurst: () => void;
}

export const TrayFlyout: React.FC<TrayFlyoutProps> = ({
  open,
  onClose,
  settings,
  onUpdate,
  onClearDrifts,
  onTriggerSnowball,
  onTriggerFestiveBurst,
}) => {
  if (!open) return null;

  const theme = THEMES[settings.themeId];

  return (
    <div
      role="dialog"
      aria-label="Управление из статусбара Windows 10"
      className="absolute bottom-11 right-2 z-40 w-[336px] max-w-[calc(100%-16px)] rounded-lg border border-white/15 bg-[#101928]/95 text-slate-100 shadow-2xl backdrop-blur-xl"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Tray Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Snowflake className="h-4 w-4 shrink-0 text-amber-300" />
            <span className="truncate text-sm font-semibold text-white">
              Новогодняя сказка
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            {settings.enabled ? 'Активна на рабочем столе' : 'Пауза · оверлей скрыт'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onUpdate({ enabled: !settings.enabled })}
          aria-pressed={settings.enabled}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            settings.enabled
              ? 'bg-amber-400/20 text-amber-200 border border-amber-300/35 hover:bg-amber-400/30'
              : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10'
          }`}
        >
          <Power className="h-3.5 w-3.5" />
          {settings.enabled ? 'Вкл' : 'Выкл'}
        </button>
      </div>

      {/* Scrollable Quick Controls */}
      <div className="max-h-[380px] overflow-y-auto winter-scroll p-3.5 space-y-3.5 text-xs">
        {/* Quick Festive Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!settings.snowmenEnabled || !settings.snowballsEnabled}
            onClick={onTriggerSnowball}
            className="flex items-center justify-center gap-1.5 rounded-md border border-sky-400/25 bg-sky-500/15 px-2.5 py-2 text-xs font-medium text-sky-100 hover:bg-sky-500/25 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Target className="h-3.5 w-3.5 shrink-0" />
            Бросить снежок
          </button>
          <button
            type="button"
            onClick={onTriggerFestiveBurst}
            className="flex items-center justify-center gap-1.5 rounded-md border border-amber-400/25 bg-amber-500/15 px-2.5 py-2 text-xs font-medium text-amber-100 hover:bg-amber-500/25 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            Чудо-искра
          </button>
        </div>

        {/* Snowfall & Wind */}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between text-slate-200">
            <span className="font-medium">Снегопад</span>
            <span className="font-mono-code text-slate-400 tabular-nums">
              {settings.snowDensity} снеж.
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={900}
            step={5}
            value={settings.snowDensity}
            onChange={(e) => onUpdate({ snowDensity: Number(e.target.value) })}
            aria-label="Интенсивность снегопада"
            className="winter-slider w-full"
          />

          <div className="flex items-center justify-between pt-1 text-slate-200">
            <span className="flex items-center gap-1.5 font-medium">
              <Wind className="h-3.5 w-3.5 text-slate-400" />
              Ветер
            </span>
            <span className="font-mono-code text-slate-400 tabular-nums">
              {settings.windStrength > 0 ? '+' : ''}
              {settings.windStrength.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={-1.5}
            max={1.5}
            step={0.05}
            value={settings.windStrength}
            onChange={(e) => onUpdate({ windStrength: Number(e.target.value) })}
            aria-label="Сила ветра"
            className="winter-slider w-full"
          />

          <button
            type="button"
            disabled={!settings.snowCapsOnIcons}
            onClick={onClearDrifts}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RotateCcw className="h-3 w-3 text-sky-300" />
            Сбросить сугробы
          </button>
        </div>

        {/* Garlands */}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-200">Гирлянда на панели задач</span>
            <button
              type="button"
              onClick={() => onUpdate({ garlandsEnabled: !settings.garlandsEnabled })}
              className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                settings.garlandsEnabled
                  ? 'bg-amber-400/20 text-amber-200'
                  : 'bg-white/5 text-slate-400'
              }`}
            >
              {settings.garlandsEnabled ? 'Горит' : 'Выкл'}
            </button>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {(Object.keys(GARLAND_PALETTES) as GarlandMode[]).map((mode) => {
              const p = GARLAND_PALETTES[mode];
              const active = settings.garlandMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  title={p.name}
                  onClick={() => onUpdate({ garlandMode: mode, garlandsEnabled: true })}
                  className={`flex items-center justify-center gap-0.5 rounded-md border py-1.5 cursor-pointer transition-all ${
                    active
                      ? 'border-amber-300/70 bg-white/10'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/10'
                  }`}
                >
                  {p.bulbs.slice(0, 3).map((c, idx) => (
                    <span
                      key={idx}
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </button>
              );
            })}
          </div>
        </div>

        {/* Critters & Snowballs */}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-200">Зверята у курсора</span>
            <button
              type="button"
              onClick={() => onUpdate({ crittersEnabled: !settings.crittersEnabled })}
              className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                settings.crittersEnabled
                  ? 'bg-emerald-400/20 text-emerald-200'
                  : 'bg-white/5 text-slate-400'
              }`}
            >
              {settings.crittersEnabled ? 'Играют' : 'Отдыхают'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['fox', 'Лисичка'],
                ['wolf', 'Волк'],
                ['bunny', 'Зайчик'],
                ['owl', 'Совёнок'],
              ] as const
            ).map(([key, label]) => {
              const active = settings.crittersEnabled && settings.activeCritters[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    onUpdate({
                      crittersEnabled: true,
                      activeCritters: {
                        ...settings.activeCritters,
                        [key]: !settings.activeCritters[key],
                      },
                    })
                  }
                  className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-amber-300/50 bg-amber-400/15 text-amber-100'
                      : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="font-medium text-slate-200">Снеговики</span>
            <button
              type="button"
              onClick={() => onUpdate({ snowmenEnabled: !settings.snowmenEnabled })}
              className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                settings.snowmenEnabled
                  ? 'bg-sky-400/20 text-sky-100'
                  : 'bg-white/5 text-slate-400'
              }`}
            >
              {settings.snowmenEnabled ? 'На экране' : 'Выкл'}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-200">Снежки в экран</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onUpdate({ snowballsEnabled: !settings.snowballsEnabled })}
                className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                  settings.snowballsEnabled
                    ? 'bg-sky-400/25 text-sky-100'
                    : 'bg-rose-500/20 text-rose-200'
                }`}
              >
                {settings.snowballsEnabled ? 'Вкл' : 'Выкл'}
              </button>
              {settings.snowballsEnabled &&
                (['rare', 'normal', 'lively'] as SnowballFrequency[]).map((freq) => {
                  const label =
                    freq === 'rare' ? 'Редко' : freq === 'normal' ? 'Обычно' : 'Весело';
                  const isSelected = settings.snowballFrequency === freq;
                  return (
                    <button
                      key={freq}
                      type="button"
                      onClick={() =>
                        onUpdate({
                          snowmenEnabled: true,
                          snowballsEnabled: true,
                          snowballFrequency: freq,
                        })
                      }
                      className={`rounded px-1.5 py-0.5 text-[11px] cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-white/15 text-white'
                          : 'bg-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
            </div>
          </div>
        </div>

        {/* Theme & Monitors */}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-200">Тема</span>
            <span className="text-[11px] text-slate-400">{theme.name}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(THEMES) as ThemeId[]).map((tid) => {
              const t = THEMES[tid];
              const active = settings.themeId === tid;
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() =>
                    onUpdate({ themeId: tid, garlandMode: t.defaultGarlandMode })
                  }
                  className={`truncate rounded-md border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-300/60 bg-amber-400/15 text-amber-100'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {t.name}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="flex items-center gap-1.5 font-medium text-slate-200">
              <Monitor className="h-3.5 w-3.5 text-slate-400" />
              Мониторы
            </span>
            <div className="flex items-center gap-1">
              {(['single', 'dual', 'triple'] as MonitorLayout[]).map((layout) => {
                const countLabel = layout === 'single' ? '1' : layout === 'dual' ? '2' : '3';
                return (
                  <button
                    key={layout}
                    type="button"
                    onClick={() => onUpdate({ monitorLayout: layout })}
                    className={`rounded px-2 py-0.5 text-[11px] font-mono-code cursor-pointer transition-colors ${
                      settings.monitorLayout === layout
                        ? 'bg-amber-400/20 text-amber-200'
                        : 'bg-white/5 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {countLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Audio & Low CPU */}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onUpdate({ soundEnabled: !settings.soundEnabled })}
              className="flex items-center gap-1.5 font-medium text-slate-200 hover:text-white cursor-pointer"
            >
              {settings.soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-amber-300" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span>Звуки зимы</span>
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              disabled={!settings.soundEnabled}
              value={settings.soundVolume}
              onChange={(e) => onUpdate({ soundVolume: Number(e.target.value) })}
              aria-label="Громкость звуковых эффектов"
              className="winter-slider w-28 disabled:opacity-40"
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="flex items-center gap-1.5 text-slate-300">
              <Cpu className="h-3.5 w-3.5 text-slate-400" />
              Режим FPS (Direct2D)
            </span>
            <div className="flex items-center gap-1">
              {([30, 60] as const).map((fps) => (
                <button
                  key={fps}
                  type="button"
                  onClick={() => onUpdate({ fpsCap: fps })}
                  className={`rounded px-2 py-0.5 text-[11px] font-mono-code cursor-pointer ${
                    settings.fpsCap === fps
                      ? 'bg-emerald-400/20 text-emerald-200'
                      : 'bg-white/5 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {fps} FPS
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Tray Footer */}
      <div className="flex items-center justify-between border-t border-white/10 px-4 py-2 text-[11px] text-slate-400">
        <span>Статусбар Windows 10</span>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-300 hover:text-white cursor-pointer"
        >
          Свернуть
        </button>
      </div>
    </div>
  );
};
