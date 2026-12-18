import React, { useRef } from 'react';
import {
  Cpu,
  ImagePlus,
  Monitor,
  Rabbit,
  RotateCcw,
  Snowflake,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import {
  AppSettings,
  GarlandMode,
  MonitorLayout,
  SnowballFrequency,
  ThemeId,
} from '../types';
import { GARLAND_PALETTES, THEMES } from '../themes';
import { festiveAudio } from '../audio/festiveAudio';

interface ControlDeckProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onTriggerSnowball: () => void;
  onClearDrifts: () => void;
  onResetDefaults: () => void;
}

export const ControlDeck: React.FC<ControlDeckProps> = ({
  settings,
  onUpdate,
  onTriggerSnowball,
  onClearDrifts,
  onResetDefaults,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleScreenshotUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdate({ customWallpaperUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-8">
      {/* Section 1: Themes & Atmosphere */}
      <section id="themes-section" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-800/80 pb-3">
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">
              Темы оформления и ваш экран Windows 10
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              В нативном приложении эффекты рисуются прямо поверх вашего существующего стола и окон.
              Здесь можно примерить тему или загрузить скриншот своего экрана.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleScreenshotUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0d1728] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-300/50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ImagePlus className="h-3.5 w-3.5 text-amber-300" />
              Примерить на своём скриншоте
            </button>
            {settings.customWallpaperUrl && (
              <button
                type="button"
                onClick={() => onUpdate({ customWallpaperUrl: null })}
                className="flex items-center gap-1 text-xs font-medium text-amber-300 hover:text-amber-200 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Вернуть тему
              </button>
            )}
            <button
              type="button"
              onClick={onResetDefaults}
              className="text-xs font-medium text-slate-400 hover:text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              Сбросить настройки
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(THEMES) as ThemeId[]).map((id) => {
            const t = THEMES[id];
            const active = settings.themeId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  festiveAudio.unlock();
                  festiveAudio.playChime(2);
                  onUpdate({
                    themeId: id,
                    garlandMode: t.defaultGarlandMode,
                  });
                }}
                className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-300/70 bg-[#122036]'
                    : 'border-slate-800 bg-[#0d1728] hover:border-slate-700'
                }`}
              >
                <div
                  className="relative h-28 w-full overflow-hidden"
                  style={{ background: t.fallbackGradient }}
                >
                  <img
                    src={t.wallpaperUrl}
                    alt={t.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0d1728]/80 via-transparent to-transparent" />
                </div>
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">
                        {t.name}
                      </span>
                      {active && (
                        <span className="text-[11px] font-medium text-amber-300">
                          Активна
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      {t.subtitle}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: Snow, Taskbar Garlands, Critters & Snowballs */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Card 1: Snow & Taskbar Garlands */}
        <div className="rounded-lg border border-slate-800 bg-[#0d1728] p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-semibold text-white">
              <Snowflake className="h-4 w-4 text-sky-300" />
              Снег и гирлянды
            </h3>
            <button
              type="button"
              onClick={() => onUpdate({ garlandsEnabled: !settings.garlandsEnabled })}
              className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                settings.garlandsEnabled
                  ? 'bg-amber-400/15 text-amber-200 border border-amber-300/30'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {settings.garlandsEnabled ? 'Гирлянда вкл' : 'Гирлянда выкл'}
            </button>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Плотность снегопада</span>
                <span className="font-mono-code text-slate-400 tabular-nums">
                  {settings.snowDensity} снежинок
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={900}
                step={5}
                value={settings.snowDensity}
                onChange={(e) => onUpdate({ snowDensity: Number(e.target.value) })}
                className="winter-slider w-full"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <Wind className="h-3.5 w-3.5 text-slate-400" />
                  Порывы ветра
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
                className="winter-slider w-full"
              />
            </div>

            <div className="space-y-2">
              <span className="block text-xs text-slate-300">
                Палитра гирлянды на панели задач
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {(Object.keys(GARLAND_PALETTES) as GarlandMode[]).map((mode) => {
                  const p = GARLAND_PALETTES[mode];
                  const active = settings.garlandMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        festiveAudio.unlock();
                        festiveAudio.playChime(4);
                        onUpdate({ garlandMode: mode, garlandsEnabled: true });
                      }}
                      className={`flex items-center justify-between rounded-md border px-3 py-2 text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-300/60 bg-amber-400/10 text-white'
                          : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span>{p.name}</span>
                      <span className="flex items-center gap-1.5">
                        {p.bulbs.map((c, idx) => (
                          <span
                            key={idx}
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center justify-between pt-1 text-xs text-slate-300 cursor-pointer">
              <span>Сугробы на окнах, иконках и панели (растут вплоть до всего экрана)</span>
              <input
                type="checkbox"
                checked={settings.snowCapsOnIcons}
                onChange={(e) => onUpdate({ snowCapsOnIcons: e.target.checked })}
                className="h-4 w-4 accent-amber-400 rounded cursor-pointer ml-2 shrink-0"
              />
            </label>

            <button
              type="button"
              disabled={!settings.snowCapsOnIcons}
              onClick={onClearDrifts}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0a1220] py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400/50 hover:text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="h-3.5 w-3.5 text-sky-300" />
              Сбросить сугробы
            </button>
          </div>
        </div>

        {/* Card 2: Interactive Critters & Snowmen Snowballs */}
        <div className="rounded-lg border border-slate-800 bg-[#0d1728] p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-semibold text-white">
              <Rabbit className="h-4 w-4 text-amber-300" />
              Зверята и снеговики
            </h3>
            <button
              type="button"
              onClick={() => onUpdate({ crittersEnabled: !settings.crittersEnabled })}
              className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                settings.crittersEnabled
                  ? 'bg-emerald-400/15 text-emerald-200 border border-emerald-300/30'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {settings.crittersEnabled ? 'На экране' : 'Спрятаны'}
            </button>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <span className="block text-xs text-slate-300">
                Активные персонажи (бегают за мышкой)
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    ['fox', 'Лисичка'],
                    ['wolf', 'Волк'],
                    ['bunny', 'Зайчик'],
                    ['owl', 'Совёнок'],
                  ] as const
                ).map(([key, name]) => {
                  const active = settings.activeCritters[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        festiveAudio.unlock();
                        if (!active) festiveAudio.playCritterChirrup(key);
                        onUpdate({
                          crittersEnabled: true,
                          activeCritters: {
                            ...settings.activeCritters,
                            [key]: !active,
                          },
                        });
                      }}
                      className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'border-amber-300/60 bg-amber-400/15 text-amber-100'
                          : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Игривость у курсора</span>
                <span className="font-mono-code text-slate-400 tabular-nums">
                  {Math.round(settings.critterPlayfulness * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={settings.critterPlayfulness}
                onChange={(e) =>
                  onUpdate({ critterPlayfulness: Number(e.target.value) })
                }
                className="winter-slider w-full"
              />
            </div>

            <div className="border-t border-slate-800 pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">
                  Снеговики на панели задач
                </span>
                <button
                  type="button"
                  onClick={() => onUpdate({ snowmenEnabled: !settings.snowmenEnabled })}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                    settings.snowmenEnabled
                      ? 'bg-sky-400/20 text-sky-200'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {settings.snowmenEnabled ? 'Вкл' : 'Выкл'}
                </button>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">
                  Бросание снежков в экран
                </span>
                <button
                  type="button"
                  onClick={() => onUpdate({ snowballsEnabled: !settings.snowballsEnabled })}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                    settings.snowballsEnabled
                      ? 'bg-sky-400/20 text-sky-200'
                      : 'bg-rose-500/20 text-rose-200'
                  }`}
                >
                  {settings.snowballsEnabled ? 'Вкл' : 'Отключены'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['rare', 'normal', 'lively'] as SnowballFrequency[]).map((freq) => {
                  const label =
                    freq === 'rare' ? 'Редко' : freq === 'normal' ? 'Обычно' : 'Весело';
                  const active = settings.snowballsEnabled && settings.snowballFrequency === freq;
                  return (
                    <button
                      key={freq}
                      type="button"
                      disabled={!settings.snowballsEnabled}
                      onClick={() =>
                        onUpdate({
                          snowmenEnabled: true,
                          snowballsEnabled: true,
                          snowballFrequency: freq,
                        })
                      }
                      className={`rounded-md border py-1.5 text-xs cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        active
                          ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                          : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={!settings.snowmenEnabled || !settings.snowballsEnabled}
                onClick={() => {
                  festiveAudio.unlock();
                  onTriggerSnowball();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-sky-400/35 bg-sky-500/15 py-2 text-xs font-medium text-sky-100 hover:bg-sky-500/25 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Target className="h-3.5 w-3.5" />
                Бросить снежок в экран сейчас
              </button>
            </div>
          </div>
        </div>

        {/* Card 3: Multi-Monitor, Sound FX & Low CPU */}
        <div
          id="monitors-section"
          className="rounded-lg border border-slate-800 bg-[#0d1728] p-5 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-semibold text-white">
              <Monitor className="h-4 w-4 text-emerald-300" />
              Мониторы, звук и CPU
            </h3>
            <Sparkles className="h-4 w-4 text-slate-500" />
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <span className="block text-xs text-slate-300">
                Симуляция мультимониторной конфигурации
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['single', '1 монитор'],
                    ['dual', '2 монитора'],
                    ['triple', '3 монитора'],
                  ] as [MonitorLayout, string][]
                ).map(([layout, label]) => (
                  <button
                    key={layout}
                    type="button"
                    onClick={() => onUpdate({ monitorLayout: layout })}
                    className={`rounded-md border px-2 py-2 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      settings.monitorLayout === layout
                        ? 'border-amber-300/60 bg-amber-400/15 text-amber-100'
                        : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                В Rust используется <span className="font-mono-code text-slate-300">EnumDisplayMonitors</span> —
                зверята перебегают между экранами, а гирлянды ложатся на каждую панель задач.
              </p>
            </div>

            <div className="border-t border-slate-800 pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    festiveAudio.unlock();
                    onUpdate({ soundEnabled: !settings.soundEnabled });
                  }}
                  className="flex items-center gap-2 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
                >
                  {settings.soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-amber-300" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-slate-500" />
                  )}
                  Праздничные звуковые эффекты
                </button>
                <span className="font-mono-code text-xs text-slate-400 tabular-nums">
                  {settings.soundEnabled ? `${Math.round(settings.soundVolume * 100)}%` : 'Выкл'}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                disabled={!settings.soundEnabled}
                value={settings.soundVolume}
                onChange={(e) => onUpdate({ soundVolume: Number(e.target.value) })}
                className="winter-slider w-full disabled:opacity-40"
              />
            </div>

            <div className="border-t border-slate-800 pt-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <Cpu className="h-3.5 w-3.5 text-emerald-300" />
                  Ограничение FPS (экономия CPU)
                </span>
                <div className="flex items-center gap-1">
                  {([30, 60] as const).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      onClick={() => onUpdate({ fpsCap: fps })}
                      className={`rounded px-2.5 py-1 font-mono-code text-[11px] cursor-pointer ${
                        settings.fpsCap === fps
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {fps} FPS
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Автопауза в полноэкранных играх</span>
                <input
                  type="checkbox"
                  checked={settings.lowCpuIdlePause}
                  onChange={(e) => onUpdate({ lowCpuIdlePause: e.target.checked })}
                  className="h-4 w-4 accent-emerald-400 rounded cursor-pointer"
                />
              </label>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
