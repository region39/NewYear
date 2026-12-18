import { useCallback, useEffect, useState } from 'react';
import { Download, SlidersHorizontal, Snowflake, Target } from 'lucide-react';
import { AppSettings, SimulationStats } from './types';
import { DEFAULT_SETTINGS, THEMES } from './themes';
import { festiveAudio } from './audio/festiveAudio';
import { Win10DesktopStage } from './components/Win10DesktopStage';
import { ControlDeck } from './components/ControlDeck';
import { RustCodeStudio } from './components/RustCodeStudio';
import { RUST_PROJECT_FILES } from './rust/rustProjectFiles';
import { downloadRustProjectZip } from './utils/zipExport';

const STORAGE_KEY = 'novogodnyaya_skazka_win10_settings_v1';

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      activeCritters: {
        ...DEFAULT_SETTINGS.activeCritters,
        ...(parsed.activeCritters ?? {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [trayOpen, setTrayOpen] = useState(false);
  const [snowballSignal, setSnowballSignal] = useState(0);
  const [burstSignal, setBurstSignal] = useState(0);
  const [clearDriftsSignal, setClearDriftsSignal] = useState(0);
  const [stats, setStats] = useState<SimulationStats>({
    fps: 60,
    activeParticles: 95,
    activeSplats: 0,
    estimatedCpuPercent: 0.9,
  });

  const isOverlay =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('overlay') === '1';

  useEffect(() => {
    if (!isOverlay) return;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.classList.remove('bg-[#09111e]');
  }, [isOverlay]);

  useEffect(() => {
    festiveAudio.setConfig(settings.soundEnabled, settings.soundVolume);
    try {
      const toStore = { ...settings, customWallpaperUrl: null };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // Ignore storage quota errors
    }
    if (isOverlay && window.electronOverlay) {
      window.electronOverlay.sendState(settings);
    }
  }, [settings, isOverlay]);

  useEffect(() => {
    if (!isOverlay || !window.electronOverlay) return;
    window.electronOverlay.onCommand((cmd) => {
      switch (cmd.type) {
        case 'toggleEnabled':
          setSettings((p) => ({ ...p, enabled: !p.enabled }));
          break;
        case 'toggleSnowCaps':
          setSettings((p) => ({ ...p, snowCapsOnIcons: !p.snowCapsOnIcons }));
          break;
        case 'toggleGarlands':
          setSettings((p) => ({ ...p, garlandsEnabled: !p.garlandsEnabled }));
          break;
        case 'toggleCritters':
          setSettings((p) => ({ ...p, crittersEnabled: !p.crittersEnabled }));
          break;
        case 'toggleSnowmen':
          setSettings((p) => ({ ...p, snowmenEnabled: !p.snowmenEnabled }));
          break;
        case 'toggleSnowballs':
          setSettings((p) => ({ ...p, snowballsEnabled: !p.snowballsEnabled }));
          break;
        case 'toggleSound':
          setSettings((p) => ({ ...p, soundEnabled: !p.soundEnabled }));
          break;
        case 'setTheme':
          if (typeof cmd.value === 'string') {
            setSettings((p) => ({ ...p, themeId: cmd.value as AppSettings['themeId'] }));
          }
          break;
        case 'setFpsCap':
          if (cmd.value === 30 || cmd.value === 60) {
            setSettings((p) => ({ ...p, fpsCap: cmd.value as 30 | 60 }));
          }
          break;
        case 'throwSnowball':
          festiveAudio.unlock();
          setSnowballSignal((n) => n + 1);
          break;
        case 'clearDrifts':
          festiveAudio.unlock();
          festiveAudio.playChime(3);
          setClearDriftsSignal((n) => n + 1);
          break;
        case 'burst':
          festiveAudio.unlock();
          festiveAudio.playSleighBells();
          setBurstSignal((n) => n + 1);
          break;
      }
    });
  }, [isOverlay]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleStatsUpdate = useCallback((nextStats: SimulationStats) => {
    setStats(nextStats);
  }, []);

  const handleDownloadZip = () => {
    downloadRustProjectZip(
      'novogodnyaya-skazka-win10-rust.zip',
      RUST_PROJECT_FILES.map((f) => ({
        path: `novogodnyaya-skazka/${f.path}`,
        content: f.content,
      }))
    );
  };

  const theme = THEMES[settings.themeId];

  if (isOverlay) {
    return (
      <Win10DesktopStage
        settings={settings}
        onUpdate={updateSettings}
        snowballSignal={snowballSignal}
        burstSignal={burstSignal}
        clearDriftsSignal={clearDriftsSignal}
        onClearDrifts={() => setClearDriftsSignal((n) => n + 1)}
        onStatsUpdate={handleStatsUpdate}
        trayOpen={trayOpen}
        setTrayOpen={setTrayOpen}
        overlayMode
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#09111e] text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-[#09111e]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-8 px-6 py-4">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="#desktop-stage"
            className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Новогодняя сказка
          </a>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <a
              href="#desktop-stage"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Сцена стола
            </a>
            <a
              href="#themes-section"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Темы и эффекты
            </a>
            <a
              href="#monitors-section"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Мониторы
            </a>
            <a
              href="#rust-source-section"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Исходники Rust
            </a>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            type="button"
            onClick={handleDownloadZip}
            className="flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Скачать Rust (.zip)
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-12 px-6 py-8">
        {/* Hero Intro + Live Desktop Simulation Stage */}
        <section id="desktop-stage" className="space-y-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-medium text-amber-300">
                Windows 10 · Rust + Direct2D + DirectComposition · Мультимонитор
              </p>
              <h1 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl [text-wrap:balance]">
                Зимняя сказка на вашем рабочем столе
              </h1>
              <p className="text-sm leading-relaxed text-slate-300 sm:text-[15px]">
                Падающий снег, мерцающие гирлянды вдоль панели задач, зверята, играющие с курсором,
                и снеговики, бросающие снежки прямо в экран. Нажмите на снежинку в статусбаре справа
                внизу окна Windows 10 для быстрого управления.
              </p>
            </div>

            {/* Quiet Live Simulation Readout + Direct Stage Actions */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-[#0d1728] px-3.5 py-2 text-xs text-slate-300 font-mono-code tabular-nums">
                <span>{stats.fps} FPS</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>{stats.activeParticles} част.</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>~{stats.estimatedCpuPercent}% CPU</span>
              </div>

              <button
                type="button"
                disabled={!settings.snowmenEnabled || !settings.snowballsEnabled}
                onClick={() => {
                  festiveAudio.unlock();
                  setSnowballSignal((n) => n + 1);
                }}
                className="flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3.5 py-2 text-xs font-medium text-sky-100 hover:bg-sky-500/25 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Target className="h-3.5 w-3.5" />
                Кинуть снежок
              </button>

              <button
                type="button"
                onClick={() => {
                  festiveAudio.unlock();
                  setTrayOpen((v) => !v);
                }}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0d1728] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-amber-300/50 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-amber-300" />
                Меню статусбара
              </button>
            </div>
          </div>

          {/* Interactive Win10 Desktop Viewport */}
          <Win10DesktopStage
            settings={settings}
            onUpdate={updateSettings}
            snowballSignal={snowballSignal}
            burstSignal={burstSignal}
            clearDriftsSignal={clearDriftsSignal}
            onClearDrifts={() => setClearDriftsSignal((n) => n + 1)}
            onStatsUpdate={handleStatsUpdate}
            trayOpen={trayOpen}
            setTrayOpen={setTrayOpen}
          />

          {/* Subtle Unboxed Stage Hint Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <Snowflake className="h-3.5 w-3.5 text-amber-300" />
              <span>Тема: {theme.name}</span>
              <span aria-hidden="true">·</span>
              <span>Проведите мышкой по сугробам на окнах, иконках и панели, чтобы смахнуть снег</span>
              <span aria-hidden="true">·</span>
              <span>Вне нижней зоны волк гоняется за зайцем, а к лисице прилетает ворона с сыром</span>
            </div>
            <button
              type="button"
              onClick={() => {
                festiveAudio.unlock();
                festiveAudio.playSleighBells();
                setBurstSignal((n) => n + 1);
              }}
              className="text-amber-300 hover:text-amber-200 font-medium cursor-pointer whitespace-nowrap"
            >
              Запустить праздничный салют
            </button>
          </div>
        </section>

        {/* Customization Controls */}
        <ControlDeck
          settings={settings}
          onUpdate={updateSettings}
          onTriggerSnowball={() => setSnowballSignal((n) => n + 1)}
          onClearDrifts={() => {
            festiveAudio.unlock();
            festiveAudio.playChime(3);
            setClearDriftsSignal((n) => n + 1);
          }}
          onResetDefaults={() => {
            festiveAudio.unlock();
            festiveAudio.playChime(0);
            setSettings(DEFAULT_SETTINGS);
          }}
        />

        {/* Complete Downloadable Native Rust Source Project */}
        <RustCodeStudio />
      </main>

      <footer className="mt-12 border-t border-slate-800/80 py-6">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-400">
          <span>Новогодняя сказка · Локальное приложение для Windows 10 на Rust</span>
          <span>Direct2D + DirectComposition · Управление из статусбара</span>
        </div>
      </footer>
    </div>
  );
}
