import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronUp,
  FileCode2,
  Folder,
  HardDrive,
  Music,
  Snowflake,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppSettings, SimulationStats } from '../types';
import { GARLAND_PALETTES, THEMES } from '../themes';
import { festiveAudio } from '../audio/festiveAudio';
import { TrayFlyout } from './TrayFlyout';

declare global {
  interface Window {
    electronOverlay?: {
      setIgnoreMouse: (ignore: boolean) => void;
      onCommand: (cb: (cmd: { type: string; value?: unknown }) => void) => void;
      onActiveWindow?: (
        cb: (rect: { x: number; y: number; width: number; height: number } | null) => void
      ) => void;
      onPhrasesConfig?: (
        cb: (cfg: { phrases?: string[]; freq?: 'often' | 'normal' | 'rare' | 'off' }) => void
      ) => void;
      sendState: (state: AppSettings) => void;
    };
  }
}

const SNOWMAN_PHRASES = [
  'Опять снег, опять убирать',
  'Что баба-Лена, что я вам завхоз...',
  'Какая техника?...ручной труд облагораживает!',
  'Скоро лето!',
  'Уволюсь нафиг...',
  'Саша, а ты говорил что это мочевой пузырь',
];

function loadSavedTreeRatio(): number {
  try {
    const raw = localStorage.getItem('newyear_tree_x_ratio');
    if (raw) {
      const val = parseFloat(raw);
      if (Number.isFinite(val) && val >= 0.05 && val <= 0.95) return val;
    }
  } catch {
    // ignore
  }
  return 0.74;
}

interface Win10DesktopStageProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  snowballSignal: number;
  burstSignal: number;
  clearDriftsSignal: number;
  onClearDrifts: () => void;
  onStatsUpdate: (stats: SimulationStats) => void;
  trayOpen: boolean;
  setTrayOpen: React.Dispatch<React.SetStateAction<boolean>>;
  overlayMode?: boolean;
}

interface SnowflakeParticle {
  x: number;
  y: number;
  z: number;
  r: number;
  vy: number;
  vx: number;
  phase: number;
  wobbleFreq: number;
  tilt: number;
  spin: number;
  variant: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
}

interface FlyingSnowball {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number;
  speed: number;
}

interface FrostSplat {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  rays: { angle: number; len: number; width: number }[];
}

interface PawPrint {
  x: number;
  y: number;
  life: number;
  facing: number;
}

interface CritterState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  phase: number;
  excited: number;
  pounceCooldown: number;
  onGround: boolean;
  curled: boolean;
}

interface SnowmanState {
  side: 'left' | 'right';
  x: number;
  windup: number;
  throwing: boolean;
  bobPhase: number;
  shoveling: boolean;
  shovelPhase: number;
  shovelDir: number;
  returningHome: boolean;
  bubbleText: string;
  bubbleTimer: number;
}

interface SnowSurface {
  id: string;
  x: number;
  y: number;
  width: number;
  maxHeight: number;
  binSize: number;
  bins: Float32Array;
}

type FablePhase =
  | 'IDLE'
  | 'CROW_ARRIVING'
  | 'FOX_SITTING'
  | 'CROW_CAWING'
  | 'CHEESE_FALLING'
  | 'FOX_EATING'
  | 'CROW_DEPARTING';

interface FableState {
  phase: FablePhase;
  timer: number;
  cooldown: number;
  treeX: number;
  crowX: number;
  crowY: number;
  crowFacing: number;
  wingPhase: number;
  cawPlayed: boolean;
  hasCheeseInBeak: boolean;
  cheeseX: number;
  cheeseY: number;
  cheeseVy: number;
  cheeseRot: number;
  foxSitting: boolean;
  foxLookingUp: boolean;
  bubbleText: string;
  bubbleTarget: 'crow' | 'fox';
  bubbleTimer: number;
}

type WBSceneMode =
  | 'chase'
  | 'burrow_snow'
  | 'tree_scare'
  | 'bunny_tease'
  | 'snowball_toss'
  | 'howl_chorus'
  | 'leapfrog_slide';

type WolfPosture = 'normal' | 'howl' | 'faceplant' | 'burrowed' | 'sniff' | 'tree_perch';
type BunnyPosture = 'normal' | 'howl' | 'tease' | 'burrowed' | 'slide' | 'tree_perch';

interface WBSceneState {
  mode: WBSceneMode;
  queueIndex: number;
  timer: number;
  duration: number;
  subPhase: number;
  subTimer: number;
  burrower: 'bunny' | 'wolf';
  climber: 'bunny' | 'wolf';
  snowX: number;
  guardCrowActive: boolean;
  guardCrowX: number;
  guardCrowY: number;
  guardCrowFacing: number;
  guardWingPhase: number;
  guardBubble: string;
  guardBubbleTimer: number;
  toyBallActive: boolean;
  toyBallX: number;
  toyBallY: number;
  toyBallVx: number;
  toyBallVy: number;
  toyBallTarget: 'wolf' | 'bunny';
  wolfPosture: WolfPosture;
  bunnyPosture: BunnyPosture;
  bubbleWolf: string;
  bubbleWolfTimer: number;
  bubbleBunny: string;
  bubbleBunnyTimer: number;
  audioTriggered: boolean;
}

const DESKTOP_ICONS = [
  { id: 'pc', label: 'Этот компьютер', icon: HardDrive, accent: 'text-sky-300' },
  { id: 'trash', label: 'Корзина', icon: Trash2, accent: 'text-slate-300' },
  { id: 'rust', label: 'Сказка · Rust', icon: FileCode2, accent: 'text-amber-300' },
  { id: 'folder', label: 'Ресурсы зимы', icon: Folder, accent: 'text-amber-200' },
  { id: 'music', label: 'Плейлист.m3u', icon: Music, accent: 'text-emerald-300' },
];

function createSeededDrift(
  binCount: number,
  maxHeight: number,
  wind: number,
  seedOffset: number
): Float32Array {
  const bins = new Float32Array(binCount);
  const wBias = Math.max(-1, Math.min(1, wind));
  const starterCap = Math.min(18, maxHeight * 0.42);
  for (let i = 0; i < binCount; i++) {
    const t = binCount > 1 ? i / (binCount - 1) : 0.5;
    const edgeTaper = Math.sin(t * Math.PI) * 0.7 + 0.3;
    const windSlope = 0.72 + wBias * (t - 0.5) * 0.65;
    const ripple =
      0.75 +
      0.22 * Math.sin(t * 7.5 + seedOffset) +
      0.13 * Math.cos(t * 14.0 + seedOffset * 1.7);
    bins[i] = Math.max(0, Math.min(maxHeight, starterCap * edgeTaper * windSlope * ripple));
  }
  return bins;
}

export const Win10DesktopStage: React.FC<Win10DesktopStageProps> = ({
  settings,
  onUpdate,
  snowballSignal,
  burstSignal,
  clearDriftsSignal,
  onClearDrifts,
  onStatsUpdate,
  trayOpen,
  setTrayOpen,
  overlayMode = false,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const treeRatioRef = useRef<number>(loadSavedTreeRatio());
  const treeDragRef = useRef<{ active: boolean; offsetX: number }>({ active: false, offsetX: 0 });
  const lastIgnoreMouseRef = useRef<boolean>(true);
  const snowmanPhraseCooldownRef = useRef<number>(5);
  const snowmanPhrasesRef = useRef<string[]>(SNOWMAN_PHRASES);
  const snowmanPhraseFreqRef = useRef<'often' | 'normal' | 'rare' | 'off'>('normal');
  const snowmanWanderRef = useRef<
    Record<string, { targetX: number; pauseTimer: number; speed: number; init: boolean }>
  >({});
  const activeWinRectRef = useRef<{ x: number; y: number; width: number; height: number } | null>(
    null
  );

  useEffect(() => {
    if (!overlayMode || !window.electronOverlay?.onActiveWindow) return;
    window.electronOverlay.onActiveWindow((rect) => {
      activeWinRectRef.current = rect;
    });
  }, [overlayMode]);

  useEffect(() => {
    if (!overlayMode || !window.electronOverlay?.onPhrasesConfig) return;
    window.electronOverlay.onPhrasesConfig((cfg) => {
      if (Array.isArray(cfg.phrases) && cfg.phrases.length > 0) {
        snowmanPhrasesRef.current = cfg.phrases;
      }
      if (cfg.freq) {
        snowmanPhraseFreqRef.current = cfg.freq;
        if (cfg.freq === 'off') {
          simRef.current.snowmen.forEach((sm) => {
            sm.bubbleText = '';
            sm.bubbleTimer = 0;
          });
        } else {
          snowmanPhraseCooldownRef.current = Math.min(snowmanPhraseCooldownRef.current, 1.5);
        }
      }
    });
  }, [overlayMode]);
  const iconRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [selectedIcon, setSelectedIcon] = useState<string | null>(null);
  const [wallpaperError, setWallpaperError] = useState(false);
  const [nowClock, setNowClock] = useState(() => new Date());
  const [windowPos, setWindowPos] = useState({ x: 240, y: 68 });
  const windowPosRef = useRef(windowPos);
  windowPosRef.current = windowPos;

  const dragRef = useRef<{ active: boolean; offsetX: number; offsetY: number }>({
    active: false,
    offsetX: 0,
    offsetY: 0,
  });

  const simRef = useRef({
    flakes: [] as SnowflakeParticle[],
    bursts: [] as BurstParticle[],
    snowballs: [] as FlyingSnowball[],
    splats: [] as FrostSplat[],
    pawPrints: [] as PawPrint[],
    surfaces: new Map<string, SnowSurface>(),
    cursor: { x: -999, y: -999, vx: 0, vy: 0, inside: false, idleTime: 0 },
    lastBrushSoundAt: 0,
    fox: {
      x: 180,
      y: 0,
      vx: 0,
      vy: 0,
      facing: 1,
      phase: 0,
      excited: 0,
      pounceCooldown: 0,
      onGround: true,
      curled: false,
    } as CritterState,
    wolf: {
      x: 520,
      y: 0,
      vx: 0,
      vy: 0,
      facing: -1,
      phase: 1.2,
      excited: 0,
      pounceCooldown: 0,
      onGround: true,
      curled: false,
    } as CritterState,
    bunny: {
      x: 320,
      y: 0,
      vx: 0,
      vy: 0,
      facing: -1,
      phase: 0,
      excited: 0,
      pounceCooldown: 0,
      onGround: true,
      curled: false,
    } as CritterState,
    owl: {
      x: 420,
      y: 110,
      vx: 0,
      vy: 0,
      facing: 1,
      phase: 0,
      excited: 0,
      pounceCooldown: 0,
      onGround: false,
      curled: false,
    } as CritterState,
    snowmen: [
      {
        side: 'left',
        x: 46,
        windup: 0,
        throwing: false,
        bobPhase: 0,
        shoveling: false,
        shovelPhase: 0,
        shovelDir: 1,
        returningHome: false,
        bubbleText: '',
        bubbleTimer: 0,
      },
      {
        side: 'right',
        x: 914,
        windup: 0,
        throwing: false,
        bobPhase: 1.8,
        shoveling: false,
        shovelPhase: 0.9,
        shovelDir: -1,
        returningHome: false,
        bubbleText: '',
        bubbleTimer: 0,
      },
    ] as SnowmanState[],
    fable: {
      phase: 'IDLE',
      timer: 0,
      cooldown: 12,
      treeX: 700,
      crowX: 1020,
      crowY: 130,
      crowFacing: -1,
      wingPhase: 0,
      cawPlayed: false,
      hasCheeseInBeak: true,
      cheeseX: 0,
      cheeseY: 0,
      cheeseVy: 0,
      cheeseRot: 0,
      foxSitting: false,
      foxLookingUp: false,
      bubbleText: '',
      bubbleTarget: 'crow',
      bubbleTimer: 0,
    } as FableState,
    wbScene: {
      mode: 'chase',
      queueIndex: 0,
      timer: 0,
      duration: 4.5,
      subPhase: 0,
      subTimer: 0,
      burrower: 'bunny',
      climber: 'bunny',
      snowX: 340,
      guardCrowActive: false,
      guardCrowX: 0,
      guardCrowY: 0,
      guardCrowFacing: -1,
      guardWingPhase: 0,
      guardBubble: '',
      guardBubbleTimer: 0,
      toyBallActive: false,
      toyBallX: 340,
      toyBallY: 0,
      toyBallVx: 0,
      toyBallVy: 0,
      toyBallTarget: 'wolf',
      wolfPosture: 'normal',
      bunnyPosture: 'normal',
      bubbleWolf: '',
      bubbleWolfTimer: 0,
      bubbleBunny: '',
      bubbleBunnyTimer: 0,
      audioTriggered: false,
    } as WBSceneState,
    snowballTimer: 3.6,
    width: 960,
    height: 540,
  });

  const theme = THEMES[settings.themeId];
  const monitorCount =
    settings.monitorLayout === 'single' ? 1 : settings.monitorLayout === 'dual' ? 2 : 3;

  useEffect(() => {
    setWallpaperError(false);
  }, [settings.themeId, settings.customWallpaperUrl]);

  // Immediately clear flying snowballs & splats if user disables snowballs or snowmen
  useEffect(() => {
    if (!settings.snowballsEnabled || !settings.snowmenEnabled) {
      simRef.current.snowballs.length = 0;
      simRef.current.splats.length = 0;
      simRef.current.snowmen.forEach((sm) => {
        sm.throwing = false;
        sm.windup = 0;
      });
    }
  }, [settings.snowballsEnabled, settings.snowmenEnabled]);

  useEffect(() => {
    const id = window.setInterval(() => setNowClock(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  // Trigger snowball from external button / tray
  useEffect(() => {
    if (snowballSignal === 0) return;
    if (!settingsRef.current.snowmenEnabled || !settingsRef.current.snowballsEnabled) return;
    const s = simRef.current;
    const visible =
      settingsRef.current.monitorLayout === 'single' ? [s.snowmen[1]] : s.snowmen;
    const sm = visible[Math.floor(Math.random() * visible.length)];
    sm.throwing = true;
    sm.windup = 0.01;
  }, [snowballSignal]);

  // Trigger festive spark burst from tray
  useEffect(() => {
    if (burstSignal === 0) return;
    const s = simRef.current;
    const palette = GARLAND_PALETTES[settingsRef.current.garlandMode].bulbs;
    for (let i = 0; i < 42; i++) {
      const angle = (Math.PI * 2 * i) / 42 + Math.random() * 0.2;
      const spd = 80 + Math.random() * 210;
      s.bursts.push({
        x: s.width * (0.25 + Math.random() * 0.5),
        y: s.height * (0.25 + Math.random() * 0.4),
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 40,
        life: 1.1 + Math.random() * 0.5,
        maxLife: 1.6,
        r: 2.5 + Math.random() * 2.5,
        color: palette[i % palette.length],
      });
    }
  }, [burstSignal]);

  // Clear tall snowdrifts back to light starter dusting
  useEffect(() => {
    if (clearDriftsSignal === 0) return;
    const s = simRef.current;
    s.surfaces.forEach((surf) => {
      for (let i = 0; i < surf.bins.length; i++) {
        surf.bins[i] = 0;
      }
      if (surf.width > 60) {
        const angle = -Math.PI * 0.5;
        for (let k = 0; k < 10; k++) {
          s.bursts.push({
            x: surf.x + Math.random() * surf.width,
            y: surf.y - 6,
            vx: (Math.random() - 0.5) * 140,
            vy: Math.sin(angle) * (60 + Math.random() * 90),
            life: 0.7,
            maxLife: 1.0,
            r: 2 + Math.random() * 2,
            color: '#ffffff',
          });
        }
      }
    });
  }, [clearDriftsSignal]);

  const spawnSnowBurst = (
    x: number,
    y: number,
    count: number,
    color = '#ffffff',
    biasVx = 0,
    biasVy = -35
  ) => {
    const s = simRef.current;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 30 + Math.random() * 110;
      s.bursts.push({
        x,
        y,
        vx: Math.cos(angle) * spd + biasVx * 0.45,
        vy: Math.sin(angle) * spd + biasVy * 0.35 - 20,
        life: 0.55 + Math.random() * 0.45,
        maxLife: 1.0,
        r: 1.5 + Math.random() * 2.3,
        color,
      });
    }
  };

  // Helper to sync heightfield surface bounds with DOM elements (icons, window, taskbar)
  const syncSnowSurfaces = (w: number, h: number) => {
    const s = simRef.current;
    const st = settingsRef.current;
    const taskbarTop = overlayMode ? h : h - 40;

    const ensureSurface = (
      id: string,
      x: number,
      y: number,
      width: number,
      maxHeight: number,
      binSize: number,
      seedOffset: number
    ) => {
      const binCount = Math.max(4, Math.ceil(width / binSize));
      const existing = s.surfaces.get(id);
      if (existing && existing.bins.length === binCount) {
        existing.x = x;
        existing.y = y;
        existing.width = width;
        existing.maxHeight = maxHeight;
        return existing;
      }
      const created: SnowSurface = {
        id,
        x,
        y,
        width,
        maxHeight,
        binSize,
        bins: createSeededDrift(binCount, maxHeight, st.windStrength, seedOffset),
      };
      s.surfaces.set(id, created);
      return created;
    };

    // Allow taskbar snowpack to grow all the way up flush with the real taskbar top
    ensureSurface('taskbar', 0, taskbarTop, w, taskbarTop + 12, 6, 0.7);

    if (overlayMode) {
      s.surfaces.delete('window');
      // Uneven snow caps & icicles along real desktop icon column (left side)
      const iconCount = 6;
      for (let idx = 0; idx < iconCount; idx++) {
        ensureSurface(
          `overlay-icon-${idx}`,
          14,
          26 + idx * 96,
          68,
          26,
          4,
          1.1 + idx * 1.7
        );
      }
      // Track active foreground window top edge so snow piles on its header while interior stays clear
      const aw = activeWinRectRef.current;
      if (aw && aw.width > 120 && aw.y > 10 && aw.y < h - 40) {
        ensureSurface('active-win-top', aw.x + 6, aw.y, Math.max(80, aw.width - 12), 28, 8, 3.3);
      } else {
        s.surfaces.delete('active-win-top');
      }
    } else if (st.showDesktopWindow) {
      ensureSurface(
        'window',
        windowPosRef.current.x + 2,
        windowPosRef.current.y,
        316,
        125,
        5,
        2.1
      );
    } else {
      s.surfaces.delete('window');
    }

    const stageRect = stageRef.current?.getBoundingClientRect();
    if (stageRect && !overlayMode) {
      DESKTOP_ICONS.forEach((icon, idx) => {
        const el = iconRefs.current[idx];
        if (!el) return;
        const r = el.getBoundingClientRect();
        ensureSurface(
          `icon-${icon.id}`,
          r.left - stageRect.left + 8,
          r.top - stageRect.top + 3,
          r.width - 16,
          54,
          4,
          1.3 + idx * 0.9
        );
      });
    }
  };

  // Main Canvas2D animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = stageRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(260, Math.floor(rect.height));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      simRef.current.width = w;
      simRef.current.height = h;
      syncSnowSurfaces(w, h);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    let frameAcc = 0;
    let fpsFrames = 0;
    let fpsTimer = performance.now();

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const syncFlakeCount = (targetCount: number, w: number, h: number) => {
      const flakes = simRef.current.flakes;
      while (flakes.length < targetCount) {
        const z = 0.22 + Math.random() * 0.78;
        flakes.push({
          x: Math.random() * w,
          y: Math.random() * h,
          z,
          r: 1.3 + z * 3.4,
          vy: 18 + z * 44 + (Math.random() - 0.5) * 8,
          vx: (Math.random() - 0.5) * 12,
          phase: Math.random() * Math.PI * 2,
          wobbleFreq: 1.1 + Math.random() * 1.4,
          tilt: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 1.8,
          variant: Math.floor(Math.random() * 4),
        });
      }
      if (flakes.length > targetCount) {
        flakes.length = targetCount;
      }
    };

    // Pre-rendered crisp dendritic & crystalline snowflake sprites (zero round blobs!)
    const snowflakeSprites = [0, 1, 2, 3].map((variant) => {
      const off = document.createElement('canvas');
      const size = 32;
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      if (octx) {
        octx.translate(size / 2, size / 2);
        octx.strokeStyle = '#ffffff';
        octx.fillStyle = '#ffffff';
        octx.lineCap = 'round';
        octx.lineJoin = 'round';

        const arm = 12.5;
        if (variant === 0) {
          // Classic 6-branch dendritic snowflake with double V-needles
          octx.lineWidth = 1.6;
          for (let a = 0; a < 6; a++) {
            octx.save();
            octx.rotate((a * Math.PI) / 3);
            octx.beginPath();
            octx.moveTo(0, 0);
            octx.lineTo(0, -arm);
            octx.moveTo(0, -5.2);
            octx.lineTo(-3.2, -8.2);
            octx.moveTo(0, -5.2);
            octx.lineTo(3.2, -8.2);
            octx.moveTo(0, -8.8);
            octx.lineTo(-2.4, -11.2);
            octx.moveTo(0, -8.8);
            octx.lineTo(2.4, -11.2);
            octx.stroke();
            octx.restore();
          }
        } else if (variant === 1) {
          // Fern-star crystal with hexagonal core
          octx.lineWidth = 1.45;
          octx.beginPath();
          for (let a = 0; a < 6; a++) {
            const ang = (a * Math.PI) / 3;
            const px = Math.cos(ang) * 4.2;
            const py = Math.sin(ang) * 4.2;
            if (a === 0) octx.moveTo(px, py);
            else octx.lineTo(px, py);
          }
          octx.closePath();
          octx.stroke();
          for (let a = 0; a < 6; a++) {
            octx.save();
            octx.rotate((a * Math.PI) / 3);
            octx.beginPath();
            octx.moveTo(0, -4.2);
            octx.lineTo(0, -arm);
            octx.moveTo(-2.8, -9.2);
            octx.lineTo(0, -7.0);
            octx.lineTo(2.8, -9.2);
            octx.stroke();
            octx.restore();
          }
        } else if (variant === 2) {
          // Faceted 6-point stellar ice plate
          octx.beginPath();
          for (let p = 0; p < 12; p++) {
            const ang = (p * Math.PI) / 6;
            const rad = p % 2 === 0 ? 12.2 : 4.8;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad;
            if (p === 0) octx.moveTo(px, py);
            else octx.lineTo(px, py);
          }
          octx.closePath();
          octx.globalAlpha = 0.85;
          octx.fill();
          octx.globalAlpha = 1;
          octx.lineWidth = 1.2;
          octx.stroke();
        } else {
          // Crisp 6-ray star crystal (for smaller distant flakes too)
          octx.lineWidth = 1.8;
          for (let a = 0; a < 3; a++) {
            octx.save();
            octx.rotate((a * Math.PI) / 3);
            octx.beginPath();
            octx.moveTo(0, -11.5);
            octx.lineTo(0, 11.5);
            octx.stroke();
            octx.restore();
          }
          octx.beginPath();
          for (let a = 0; a < 6; a++) {
            const ang = (a * Math.PI) / 3;
            const px = Math.cos(ang) * 3.4;
            const py = Math.sin(ang) * 3.4;
            if (a === 0) octx.moveTo(px, py);
            else octx.lineTo(px, py);
          }
          octx.closePath();
          octx.fill();
        }
      }
      return off;
    });

    const launchSnowballFrom = (sm: SnowmanState, w: number, h: number) => {
      const startX = sm.x || (sm.side === 'left' ? 58 : w - 58);
      const startY = h - 98;
      const targetX = w * (0.18 + Math.random() * 0.64);
      const targetY = h * (0.16 + Math.random() * 0.54);
      simRef.current.snowballs.push({
        startX,
        startY,
        targetX,
        targetY,
        progress: 0,
        speed: 1.35 + Math.random() * 0.35,
      });
      festiveAudio.playSnowballThrow();
    };

    const getDriftHeightAt = (surfaceId: string, x: number): number => {
      const surf = simRef.current.surfaces.get(surfaceId);
      if (!surf || surf.bins.length === 0) return 0;
      const rel = x - surf.x;
      if (rel < 0 || rel > surf.width) return 0;
      const bin = Math.min(surf.bins.length - 1, Math.max(0, Math.floor(rel / surf.binSize)));
      return surf.bins[bin] || 0;
    };

    const depositSnowOntoSurface = (
      surf: SnowSurface,
      hitX: number,
      amount: number,
      wind: number
    ) => {
      const rel = hitX - surf.x;
      if (rel < 0 || rel > surf.width) return false;
      const bin = Math.min(
        surf.bins.length - 1,
        Math.max(0, Math.floor(rel / surf.binSize))
      );
      const normX = surf.bins.length > 1 ? bin / (surf.bins.length - 1) : 0.5;
      const windBias = Math.max(0.55, 1.0 + wind * (normX - 0.5) * 0.85);
      // Full-screen taskbar snowpack can rise all the way across left/right edges to cover the desktop
      const isFullPack = surf.maxHeight > 160;
      const edgeTaper = isFullPack ? 1.0 : 0.72 + Math.sin(normX * Math.PI) * 0.28;
      const cap = surf.maxHeight * Math.min(1.06, windBias) * edgeTaper;

      const weights = [0.35, 0.72, 1.0, 0.72, 0.35];
      const windShift = wind > 0.2 ? 1 : wind < -0.2 ? -1 : 0;
      for (let k = -2; k <= 2; k++) {
        const idx = Math.max(0, Math.min(surf.bins.length - 1, bin + k));
        const wFactor = weights[k + 2] * (k === windShift ? 1.18 : 1.0);
        if (surf.bins[idx] < cap) {
          surf.bins[idx] = Math.min(cap, surf.bins[idx] + amount * wFactor);
        }
      }
      return true;
    };

    const relaxSnowDrifts = (surf: SnowSurface, wind: number, dt: number) => {
      const bins = surf.bins;
      const maxSlope = surf.maxHeight > 160 ? 2.6 : 1.65;
      for (let i = 0; i < bins.length - 1; i++) {
        const diff = bins[i] - bins[i + 1];
        if (Math.abs(diff) > maxSlope) {
          const transfer = (Math.abs(diff) - maxSlope) * 0.42;
          if (diff > 0) {
            bins[i] -= transfer;
            bins[i + 1] += transfer;
          } else {
            bins[i] += transfer;
            bins[i + 1] -= transfer;
          }
        }
      }
      // Natural wind drift creep
      if (Math.abs(wind) > 0.15) {
        const dir = wind >= 0 ? 1 : -1;
        const samples = Math.min(8, Math.max(2, Math.floor(bins.length / 18)));
        for (let sIdx = 0; sIdx < samples; sIdx++) {
          const idx = Math.floor(Math.random() * (bins.length - 2)) + 1;
          const next = idx + dir;
          if (next >= 0 && next < bins.length && bins[idx] > 2.0) {
            const creep = Math.min(bins[idx] * 0.08, Math.abs(wind) * dt * 4.5);
            bins[idx] -= creep;
            bins[next] = Math.min(surf.maxHeight, bins[next] + creep);
          }
        }
      }
    };

    const sweepSnowWithMouse = (
      cx: number,
      cy: number,
      vx: number,
      vy: number,
      snowColor: string
    ) => {
      const speed = Math.hypot(vx, vy);
      if (speed < 1.1) return;
      const brushRadius = 40;
      let totalSwept = 0;

      simRef.current.surfaces.forEach((surf) => {
        if (cx < surf.x - brushRadius || cx > surf.x + surf.width + brushRadius) return;
        if (cy < surf.y - surf.maxHeight - 24 || cy > surf.y + 20) return;

        const startBin = Math.max(
          0,
          Math.floor((cx - brushRadius - surf.x) / surf.binSize)
        );
        const endBin = Math.min(
          surf.bins.length - 1,
          Math.ceil((cx + brushRadius - surf.x) / surf.binSize)
        );

        for (let b = startBin; b <= endBin; b++) {
          const bx = surf.x + (b + 0.5) * surf.binSize;
          const dx = Math.abs(bx - cx);
          const crestY = surf.y - surf.bins[b];
          if (dx < brushRadius && cy >= crestY - brushRadius && surf.bins[b] > 0.25) {
            const falloff = 1 - dx / brushRadius;
            const carveFloor = Math.max(0, surf.y - (cy + 14));
            const removePool =
              surf.bins[b] > carveFloor
                ? surf.bins[b] - carveFloor
                : surf.bins[b] * 0.45;
            const carve = Math.min(
              surf.bins[b],
              removePool * (0.48 + Math.min(0.45, speed * 0.022)) * falloff
            );
            if (carve > 0.05) {
              surf.bins[b] -= carve;
              totalSwept += carve;
            }
          }
        }
      });

      if (totalSwept > 0.6) {
        const count = Math.min(18, Math.max(3, Math.round(totalSwept * 0.5)));
        spawnSnowBurst(
          cx,
          cy,
          count,
          snowColor,
          Math.max(-220, Math.min(220, vx * 9)),
          Math.max(-180, Math.min(80, vy * 7 - 40))
        );
        const nowMs = performance.now();
        if (nowMs - simRef.current.lastBrushSoundAt > 140) {
          simRef.current.lastBrushSoundAt = nowMs;
          festiveAudio.playSnowBrush(Math.min(1, speed / 22));
        }
      }
    };

    const drawIcicles = (surf: SnowSurface) => {
      const bins = surf.bins;
      if (bins.length < 3) return;
      let sum = 0;
      for (let i = 0; i < bins.length; i++) sum += bins[i];
      const avg = sum / bins.length;
      if (avg < 2.2) return;

      const growth = Math.min(1, (avg - 2.2) / 14);
      const step = Math.max(2, Math.round(11 / surf.binSize));
      ctx.save();
      for (let i = 1; i < bins.length - 1; i += step) {
        const localSnow = bins[i];
        if (localSnow < 2.0) continue;
        // Deterministic pseudo-random length variation per position
        const hash = Math.abs(Math.sin(i * 12.9898 + surf.y * 0.0713));
        if (hash < 0.28) continue;
        const len = (5 + hash * 18) * growth;
        const ix = surf.x + (i + 0.5) * surf.binSize;
        const iy = surf.y + 1;
        const halfW = 1.6 + hash * 1.9;

        const ig = ctx.createLinearGradient(ix, iy, ix, iy + len);
        ig.addColorStop(0, 'rgba(240, 250, 255, 0.92)');
        ig.addColorStop(0.55, 'rgba(186, 224, 253, 0.72)');
        ig.addColorStop(1, 'rgba(255, 255, 255, 0.15)');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.moveTo(ix - halfW, iy);
        ctx.lineTo(ix + halfW, iy);
        ctx.lineTo(ix + 0.35, iy + len);
        ctx.closePath();
        ctx.fill();

        // Tiny bright specular highlight along one side of the icicle
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(ix - halfW * 0.45, iy + 1);
        ctx.lineTo(ix - 0.1, iy + len * 0.78);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawSnowSurfaceDrift = (surf: SnowSurface, snowColor: string) => {
      const bins = surf.bins;
      if (bins.length < 2) return;

      let maxVal = 0;
      for (let i = 0; i < bins.length; i++) {
        if (bins[i] > maxVal) maxVal = bins[i];
      }
      if (maxVal < 0.35) return;

      const isRoundedCap = surf.id !== 'taskbar';
      const capHeight = (idx: number) => {
        if (!isRoundedCap) return bins[idx];
        const t = idx / Math.max(1, bins.length - 1);
        // Smooth dome taper so snow rolls naturally off both edges instead of flat vertical walls
        const taper = Math.pow(Math.sin(t * Math.PI), 0.72);
        return bins[idx] * taper;
      };

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(surf.x, surf.y + 1);

      const firstY = surf.y - capHeight(0);
      ctx.lineTo(surf.x, firstY);

      for (let i = 0; i < bins.length - 1; i++) {
        const x0 = surf.x + (i + 0.5) * surf.binSize;
        const y0 = surf.y - capHeight(i);
        const x1 = surf.x + (i + 1.5) * surf.binSize;
        const y1 = surf.y - capHeight(i + 1);
        const mx = (x0 + x1) * 0.5;
        const my = (y0 + y1) * 0.5;
        ctx.quadraticCurveTo(x0, y0, mx, my);
      }

      const lastX = surf.x + surf.width;
      const lastY = surf.y - capHeight(bins.length - 1);
      ctx.lineTo(lastX, lastY);
      ctx.lineTo(lastX, surf.y + 1);
      ctx.closePath();

      // Natural silky multi-stop vertical gradient — zero harsh contour lines
      const grad = ctx.createLinearGradient(0, surf.y - maxVal, 0, surf.y + 2);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      grad.addColorStop(0.18, snowColor);
      grad.addColorStop(0.5, 'rgba(222, 238, 253, 0.96)');
      grad.addColorStop(0.82, 'rgba(186, 212, 238, 0.95)');
      grad.addColorStop(1, 'rgba(148, 179, 212, 0.94)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Soft translucent top-crest glow for powdery volume
      ctx.save();
      ctx.clip();
      const topGlow = ctx.createLinearGradient(0, surf.y - maxVal, 0, surf.y - Math.max(0, maxVal - 36));
      topGlow.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
      topGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = topGlow;
      ctx.fillRect(surf.x, surf.y - maxVal - 4, surf.width, 40);
      ctx.restore();

      // Gentle powdery top edge highlight
      ctx.beginPath();
      ctx.moveTo(surf.x, firstY);
      for (let i = 0; i < bins.length - 1; i++) {
        const x0 = surf.x + (i + 0.5) * surf.binSize;
        const y0 = surf.y - capHeight(i);
        const x1 = surf.x + (i + 1.5) * surf.binSize;
        const y1 = surf.y - capHeight(i + 1);
        ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
      }
      ctx.lineTo(lastX, lastY);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      // Draw growing translucent icicles on icons and window headers
      if (surf.id !== 'taskbar') {
        drawIcicles(surf);
      }
    };

    const drawNaturalSnowflake = (f: SnowflakeParticle) => {
      const sprite = snowflakeSprites[f.variant % snowflakeSprites.length];
      const drawSize = 5.5 + f.r * 3.1;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.tilt);
      // Slight 3D tumbling foreshortening as crystal flutters in wind
      const flutterScale = 0.74 + 0.26 * Math.cos(f.phase * 1.3);
      ctx.scale(1, flutterScale);
      ctx.globalAlpha = 0.32 + f.z * 0.65;
      ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
    };

    const drawSnowMound = (x: number, y: number, snowColor: string, wRadius = 22, hRadius = 12) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(176, 208, 236, 0.72)';
      ctx.beginPath();
      ctx.ellipse(0, 1, wRadius + 2, hRadius + 1.5, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = snowColor;
      ctx.beginPath();
      ctx.ellipse(0, 2, wRadius, hRadius, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawSpeechBubble = (x: number, y: number, text: string, timer: number) => {
      if (!text || timer <= 0) return;
      ctx.save();
      ctx.globalAlpha = Math.min(1, timer * 2.2);
      ctx.font = '600 12px Manrope, sans-serif';
      const padX = 10;
      const padY = 7;
      const lineHeight = 15;
      // Max width ≈ 4 snowman widths (~40px * 4 = 160px)
      const maxBoxW = Math.min(160, simRef.current.width - 24);
      const maxTextW = maxBoxW - padX * 2;

      // Word-wrap into up to 3 lines
      const words = text.split(/\s+/);
      const lines: string[] = [];
      let current = '';
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (ctx.measureText(candidate).width <= maxTextW || !current) {
          current = candidate;
        } else {
          lines.push(current);
          current = word;
        }
      }
      if (current) lines.push(current);

      let widestLine = 0;
      for (const ln of lines) {
        const w = ctx.measureText(ln).width;
        if (w > widestLine) widestLine = w;
      }

      const boxW = Math.min(maxBoxW, Math.max(60, widestLine + padX * 2));
      const boxH = lines.length * lineHeight + padY * 2;
      const rawLeft = x - boxW * 0.5;
      const left = Math.max(12, Math.min(simRef.current.width - boxW - 12, rawLeft));
      const top = Math.max(10, y - boxH + 10);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.beginPath();
      ctx.roundRect(left, top, boxW, boxH, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Tail pointing cleanly toward speaker
      const tailX = Math.max(left + 12, Math.min(left + boxW - 12, x));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.beginPath();
      ctx.moveTo(tailX - 5, top + boxH - 1);
      ctx.lineTo(tailX + 5, top + boxH - 1);
      ctx.lineTo(tailX, top + boxH + 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      lines.forEach((ln, idx) => {
        const ly = top + padY + lineHeight * (idx + 0.5);
        ctx.fillText(ln, left + boxW * 0.5, ly, maxTextW);
      });
      ctx.restore();
    };

    const drawWolf = (
      c: CritterState,
      scarf1: string,
      scarf2: string,
      groundY: number,
      posture: WolfPosture = 'normal',
      snowColor = '#f1f5f9'
    ) => {
      if (posture === 'burrowed') {
        drawSnowMound(c.x, groundY + 13, snowColor, 26, 14);
        ctx.save();
        ctx.translate(c.x, groundY + 4);
        ctx.scale(c.facing, 1);
        const wag = Math.sin(c.phase * 7.5) * 0.36;
        ctx.save();
        ctx.translate(-3, -2);
        ctx.rotate(-1.12 + wag);
        const tailGrad = ctx.createLinearGradient(0, 0, -22, 0);
        tailGrad.addColorStop(0, '#475569');
        tailGrad.addColorStop(0.65, '#64748b');
        tailGrad.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = tailGrad;
        ctx.beginPath();
        ctx.moveTo(0, -2);
        ctx.quadraticCurveTo(-10, -7, -21, -1);
        ctx.quadraticCurveTo(-12, 6, 0, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.restore();
        return;
      }

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.facing, 1);

      const bob =
        posture === 'howl' || posture === 'faceplant' || posture === 'tree_perch'
          ? 0
          : c.onGround
          ? Math.sin(c.phase * 2) * (Math.abs(c.vx) > 8 ? 2.1 : 0.5)
          : 0;
      ctx.translate(0, bob);

      if (c.onGround && posture !== 'tree_perch') {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.ellipse(0, 15, 22, 4.2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (posture !== 'tree_perch') {
        const shadowScale = Math.max(0.35, 1 - (groundY - c.y) / 160);
        ctx.fillStyle = `rgba(0,0,0,${0.22 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(0, groundY - c.y + 15, 20 * shadowScale, 3.6 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (posture === 'faceplant') {
        ctx.save();
        ctx.rotate(0.42);
        // Wagging bushy wolf tail sticking up
        ctx.save();
        ctx.translate(-15, -3);
        ctx.rotate(-0.85 + Math.sin(c.phase * 6) * 0.24);
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.moveTo(0, -2);
        ctx.quadraticCurveTo(-11, -7, -21, 0);
        ctx.quadraticCurveTo(-10, 6, 0, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Muscular body tumbled into snow
        const coatGrad = ctx.createLinearGradient(-16, -8, 14, 10);
        coatGrad.addColorStop(0, '#64748b');
        coatGrad.addColorStop(0.55, '#94a3b8');
        coatGrad.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = coatGrad;
        ctx.beginPath();
        ctx.ellipse(0, 2, 17, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = scarf2;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(8, -4);
        ctx.lineTo(12, 6);
        ctx.stroke();
        ctx.fillStyle = '#7c8ba1';
        ctx.beginPath();
        ctx.arc(14, -1, 7.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawSnowMound(14, 12, snowColor, 13, 6.5);
        ctx.restore();
        return;
      }

      if (posture === 'howl') {
        const tailWag = Math.sin(c.phase * 3) * 0.14;
        ctx.save();
        ctx.translate(-11, 10);
        ctx.rotate(0.24 + tailWag);
        const tg = ctx.createLinearGradient(0, 0, -22, 0);
        tg.addColorStop(0, '#475569');
        tg.addColorStop(0.7, '#64748b');
        tg.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.moveTo(0, -2);
        ctx.quadraticCurveTo(-12, -7, -23, -1);
        ctx.quadraticCurveTo(-12, 6, 0, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Folded seated haunch
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.moveTo(-12, 14);
        ctx.quadraticCurveTo(-15, 2, -4, 0);
        ctx.quadraticCurveTo(4, 3, 2, 14);
        ctx.closePath();
        ctx.fill();

        // Upright chest & dorsal mantle
        const sitGrad = ctx.createLinearGradient(-4, -10, 12, 10);
        sitGrad.addColorStop(0, '#475569');
        sitGrad.addColorStop(0.55, '#94a3b8');
        sitGrad.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = sitGrad;
        ctx.beginPath();
        ctx.moveTo(-5, 13);
        ctx.quadraticCurveTo(-6, -5, 4, -10);
        ctx.quadraticCurveTo(13, -6, 11, 12);
        ctx.closePath();
        ctx.fill();

        // Front planted legs & paws
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 3.1;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(4, 4);
        ctx.lineTo(5.5, 14.5);
        ctx.moveTo(9, 4);
        ctx.lineTo(10.5, 14.5);
        ctx.stroke();

        // Draped winter scarf
        ctx.strokeStyle = scarf2;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(1, -8);
        ctx.lineTo(9.5, -3.5);
        ctx.stroke();

        // Head tilted skyward howling
        ctx.save();
        ctx.translate(6, -13);
        ctx.rotate(-0.76);
        ctx.fillStyle = '#7c8ba1';
        ctx.beginPath();
        ctx.ellipse(0, 0, 8.2, 6.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.moveTo(-5, -5);
        ctx.lineTo(-1, -15);
        ctx.lineTo(3, -5);
        ctx.closePath();
        ctx.fill();
        // Upper muzzle bridge & open lower jaw
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.moveTo(3, -4);
        ctx.lineTo(16, -2.5);
        ctx.lineTo(4, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(3, 1.8);
        ctx.lineTo(13.5, 3.6);
        ctx.lineTo(3, 4.6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(15.5, -2.2, 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.ellipse(3.5, -2, 1.7, 1.1, -0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.restore();
        return;
      }

      // === REALISTIC TIMBER WOLF RUNNING / STANDING ANATOMY ===
      const stride = Math.abs(c.vx) > 6 ? Math.sin(c.phase * 2.4) * 6.5 : 0;

      // Far-side articulated legs (subtly darker for 3D depth)
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-11, 4);
      ctx.lineTo(-13.5 - stride * 0.45, 9.5);
      ctx.lineTo(-11 - stride * 0.7, 14.5);
      ctx.moveTo(8, 5);
      ctx.lineTo(9.5 + stride * 0.4, 10);
      ctx.lineTo(8.5 + stride * 0.75, 14.5);
      ctx.stroke();

      // Lush plumed tail with dark guard hair top & silver tip
      const tailWag = Math.sin(c.phase * 3.1) * 0.2;
      ctx.save();
      ctx.translate(-16, -0.5);
      ctx.rotate(0.28 + tailWag);
      const wolfTailGrad = ctx.createLinearGradient(0, -4, -22, 4);
      wolfTailGrad.addColorStop(0, '#475569');
      wolfTailGrad.addColorStop(0.55, '#64748b');
      wolfTailGrad.addColorStop(0.85, '#94a3b8');
      wolfTailGrad.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = wolfTailGrad;
      ctx.beginPath();
      ctx.moveTo(0, -2.5);
      ctx.bezierCurveTo(-8, -7.5, -18, -5, -24, 1);
      ctx.bezierCurveTo(-18, 6.5, -8, 6, 0, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Muscular wolf body silhouette (sloping back, deep ribcage, tucked flank)
      const bodyGrad = ctx.createLinearGradient(-16, -9, 12, 11);
      bodyGrad.addColorStop(0, '#3f4d63');
      bodyGrad.addColorStop(0.42, '#7c8ba1');
      bodyGrad.addColorStop(0.78, '#cbd5e1');
      bodyGrad.addColorStop(1, '#f1f5f9');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-16, -2);
      ctx.bezierCurveTo(-12, -8.5, -2, -8, 6, -8.5);
      ctx.bezierCurveTo(13, -9, 16, -3, 14.5, 4);
      ctx.bezierCurveTo(12, 10, 4, 10, -2, 7.5);
      ctx.bezierCurveTo(-8, 6, -13, 8.5, -16, 4.5);
      ctx.closePath();
      ctx.fill();

      // Thick winter neck & shoulder ruff + dark dorsal saddle fur
      ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
      ctx.beginPath();
      ctx.moveTo(-13, -4);
      ctx.quadraticCurveTo(-2, -9.5, 9, -7.5);
      ctx.quadraticCurveTo(3, -3.5, -11, -1.5);
      ctx.closePath();
      ctx.fill();

      // Cream chest ruff & underbelly highlights
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(10.5, 3, 5.2, 6.2, 0.25, 0, Math.PI * 2);
      ctx.fill();

      // Near-side articulated hind hock & front leg with dark paw tips
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-12, 2);
      ctx.lineTo(-15 + stride * 0.4, 9);
      ctx.lineTo(-12 + stride * 0.75, 14.8);
      ctx.moveTo(10.5, 3);
      ctx.lineTo(11 - stride * 0.35, 9.5);
      ctx.lineTo(12.5 - stride * 0.7, 14.8);
      ctx.stroke();

      // Paws
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.ellipse(-11.5 + stride * 0.75, 15, 2.8, 1.4, 0, 0, Math.PI * 2);
      ctx.ellipse(13 - stride * 0.7, 15, 2.8, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle cozy festive neck scarf tucked into winter ruff
      ctx.strokeStyle = scarf2;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(6.5, -5.5);
      ctx.quadraticCurveTo(10, 0, 12.5, 5);
      ctx.stroke();
      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(7, -1);
      ctx.quadraticCurveTo(2, 3, -1, 6.5 + Math.sin(c.phase * 2) * 1.4);
      ctx.stroke();

      // Contoured wolf skull, cheek ruff, snout & ears
      ctx.save();
      ctx.translate(13.5, -6.5);
      if (posture === 'sniff') {
        ctx.rotate(0.45 + Math.sin(c.phase * 6) * 0.08);
      }

      // Cranium & fluffy silver cheek ruff
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(-6.5, -5.5);
      ctx.bezierCurveTo(-2, -9.5, 5, -8, 7.5, -2.5);
      ctx.lineTo(15.5, 0.5);
      ctx.lineTo(15, 3.2);
      ctx.bezierCurveTo(9, 4.8, 3, 6.5, -3.5, 5.5);
      ctx.bezierCurveTo(-7.5, 4, -8.5, -1.5, -6.5, -5.5);
      ctx.closePath();
      ctx.fill();

      // Pale wolf muzzle & cheek beard
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(-3.5, 1.5);
      ctx.quadraticCurveTo(4, 0, 15.2, 2.2);
      ctx.lineTo(14.2, 4.2);
      ctx.quadraticCurveTo(5, 6.2, -3.5, 5.2);
      ctx.closePath();
      ctx.fill();

      // Sloped dark muzzle bridge
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(2, -3.2);
      ctx.lineTo(15.6, 1.0);
      ctx.lineTo(15.0, 2.4);
      ctx.lineTo(3, 0.5);
      ctx.closePath();
      ctx.fill();

      // Wet black nose + specular dot
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(15.3, 1.7, 1.8, 1.3, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(15.0, 1.3, 0.45, 0, Math.PI * 2);
      ctx.fill();

      // Pointed ears with warm cream interior fur tufts
      const earLift = c.excited > 0 ? -2.2 : 0;
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(-5.5, -5.5);
      ctx.lineTo(-2.8, -16.5 + earLift);
      ctx.lineTo(0.8, -6.2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(-1.2, -6);
      ctx.lineTo(2.4, -17.5 + earLift);
      ctx.lineTo(5.2, -5.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(0.2, -6.5);
      ctx.lineTo(2.3, -13.5 + earLift);
      ctx.lineTo(3.8, -6.5);
      ctx.closePath();
      ctx.fill();

      // Piercing almond amber wolf eye with dark brow rim
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(4.2, -1.7, 2.2, 1.45, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.ellipse(4.2, -1.7, 1.65, 1.15, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(4.4, -1.7, 0.75, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(4.8, -2.1, 0.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      ctx.restore();
    };

    const drawFox = (
      c: CritterState,
      scarf1: string,
      scarf2: string,
      groundY: number,
      sitting = false,
      lookingUp = false
    ) => {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.facing, 1);

      const bob = sitting
        ? 0
        : c.onGround
        ? Math.sin(c.phase * 2) * (Math.abs(c.vx) > 8 ? 2.0 : 0.45)
        : 0;
      ctx.translate(0, bob);

      if (c.onGround) {
        ctx.fillStyle = 'rgba(0,0,0,0.26)';
        ctx.beginPath();
        ctx.ellipse(0, 14.5, sitting ? 14 : 18, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const shadowScale = Math.max(0.35, 1 - (groundY - c.y) / 160);
        ctx.fillStyle = `rgba(0,0,0,${0.22 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(0, groundY - c.y + 14.5, 16 * shadowScale, 3 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (c.curled && !sitting) {
        const curlGrad = ctx.createRadialGradient(-3, 2, 2, 0, 6, 16);
        curlGrad.addColorStop(0, '#fb923c');
        curlGrad.addColorStop(0.7, '#ea580c');
        curlGrad.addColorStop(1, '#9a3412');
        ctx.fillStyle = curlGrad;
        ctx.beginPath();
        ctx.ellipse(0, 6, 15, 8.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c2410c';
        ctx.beginPath();
        ctx.ellipse(9, 7, 9.5, 5.2, -0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fffaf4';
        ctx.beginPath();
        ctx.ellipse(15.5, 6, 4.6, 3.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ea580c';
        ctx.beginPath();
        ctx.arc(-7.5, 2, 7.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (sitting) {
        // === REALISTIC SEATED RED FOX WATCHING CROW & CHEESE ===
        const tailWag = Math.sin(c.phase * 4.2) * 0.22;
        ctx.save();
        ctx.translate(-9, 9.5);
        ctx.rotate(0.22 + tailWag);
        const fTail = ctx.createLinearGradient(0, 0, -23, 0);
        fTail.addColorStop(0, '#c2410c');
        fTail.addColorStop(0.68, '#ea580c');
        fTail.addColorStop(0.76, '#fffaf2');
        fTail.addColorStop(1, '#ffffff');
        ctx.fillStyle = fTail;
        ctx.beginPath();
        ctx.moveTo(0, -2.5);
        ctx.bezierCurveTo(-8, -8, -18, -5.5, -24, 0);
        ctx.bezierCurveTo(-18, 6.5, -8, 6, 0, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Seated haunches & russet upright back
        ctx.fillStyle = '#c2410c';
        ctx.beginPath();
        ctx.moveTo(-11, 13.5);
        ctx.quadraticCurveTo(-12, 1, -2, -1);
        ctx.quadraticCurveTo(4, 3, 2, 13.5);
        ctx.closePath();
        ctx.fill();

        const sitFoxGrad = ctx.createLinearGradient(-4, -9, 10, 11);
        sitFoxGrad.addColorStop(0, '#ea580c');
        sitFoxGrad.addColorStop(0.65, '#fb923c');
        sitFoxGrad.addColorStop(1, '#fff8ef');
        ctx.fillStyle = sitFoxGrad;
        ctx.beginPath();
        ctx.moveTo(-4, 13);
        ctx.bezierCurveTo(-4, -2, 0, -10, 5, -10.5);
        ctx.bezierCurveTo(10.5, -9, 11.5, 4, 9.5, 13);
        ctx.closePath();
        ctx.fill();

        // Creamy chest bib
        ctx.fillStyle = '#fff8ef';
        ctx.beginPath();
        ctx.ellipse(7.2, 0.5, 3.6, 7.2, 0.14, 0, Math.PI * 2);
        ctx.fill();

        // Characteristic black fox stockings & slender paws
        ctx.strokeStyle = '#1c1917';
        ctx.lineWidth = 2.7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(4.2, 6);
        ctx.lineTo(5, 14);
        ctx.moveTo(8.2, 6);
        ctx.lineTo(9, 14);
        ctx.stroke();

        // Scarf ribbon
        ctx.strokeStyle = scarf1;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(1.5, -6.5);
        ctx.lineTo(8.5, -2.5);
        ctx.stroke();
        ctx.strokeStyle = scarf2;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(2.5, -4.5);
        ctx.lineTo(-2.5, 2.5);
        ctx.stroke();

        // Tilted vulpine head gazing upward
        ctx.save();
        ctx.translate(6, -11.5);
        ctx.rotate(lookingUp ? -0.36 : -0.1);

        ctx.fillStyle = '#ea580c';
        ctx.beginPath();
        ctx.ellipse(0, 0, 7.6, 6.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // White cheek & slender muzzle
        ctx.fillStyle = '#fff8ef';
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.quadraticCurveTo(6, 0.5, 14, 2);
        ctx.quadraticCurveTo(7, 5.8, -1, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ea580c';
        ctx.beginPath();
        ctx.moveTo(2, -2.6);
        ctx.lineTo(14.2, 1.5);
        ctx.lineTo(2, 2.0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#1c1917';
        ctx.beginPath();
        ctx.arc(13.8, 1.6, 1.6, 0, Math.PI * 2);
        ctx.fill();

        // Large triangular ears with dark velvety backs
        ctx.fillStyle = '#1c1917';
        ctx.beginPath();
        ctx.moveTo(-4.5, -5);
        ctx.lineTo(-1.2, -16);
        ctx.lineTo(2.2, -5.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ea580c';
        ctx.beginPath();
        ctx.moveTo(0, -5.5);
        ctx.lineTo(4.2, -16.5);
        ctx.lineTo(6.2, -4.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.moveTo(1.2, -5.5);
        ctx.lineTo(3.8, -13);
        ctx.lineTo(5, -5.2);
        ctx.closePath();
        ctx.fill();

        // Hazel-amber fox eye
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.ellipse(4.1, -1.6, 1.6, 1.15, -0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.ellipse(4.3, -1.6, 0.55, 1.0, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(4.6, -2.0, 0.45, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
        ctx.restore();
        return;
      }

      // === REALISTIC RED FOX TROTTING / RUNNING ===
      const stride = Math.abs(c.vx) > 6 ? Math.sin(c.phase * 2.3) * 5.6 : 0;

      // Far-side slender black-stocking legs
      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-9, 4);
      ctx.lineTo(-10.5 - stride * 0.45, 9);
      ctx.moveTo(6.5, 4);
      ctx.lineTo(7.5 + stride * 0.45, 9);
      ctx.stroke();
      ctx.strokeStyle = '#1c1917';
      ctx.beginPath();
      ctx.moveTo(-10.5 - stride * 0.45, 9);
      ctx.lineTo(-8.5 - stride * 0.65, 14.2);
      ctx.moveTo(7.5 + stride * 0.45, 9);
      ctx.lineTo(8 + stride * 0.65, 14.2);
      ctx.stroke();

      // Thick plumed russet brush tail with crisp white tip
      const tailWag = Math.sin(c.phase * 3.4) * 0.19;
      ctx.save();
      ctx.translate(-14, 0.5);
      ctx.rotate(0.24 + tailWag);
      const foxTailGrad = ctx.createLinearGradient(0, 0, -24, 0);
      foxTailGrad.addColorStop(0, '#c2410c');
      foxTailGrad.addColorStop(0.65, '#ea580c');
      foxTailGrad.addColorStop(0.73, '#fffaf2');
      foxTailGrad.addColorStop(1, '#ffffff');
      ctx.fillStyle = foxTailGrad;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.bezierCurveTo(-8, -8, -19, -5.5, -25, 0.5);
      ctx.bezierCurveTo(-18, 6.5, -8, 6, 0, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Lithe contoured vulpine torso
      const foxBodyGrad = ctx.createLinearGradient(-15, -7, 12, 10);
      foxBodyGrad.addColorStop(0, '#c2410c');
      foxBodyGrad.addColorStop(0.45, '#ea580c');
      foxBodyGrad.addColorStop(0.82, '#fb923c');
      foxBodyGrad.addColorStop(1, '#fff8ef');
      ctx.fillStyle = foxBodyGrad;
      ctx.beginPath();
      ctx.moveTo(-14.5, -1);
      ctx.bezierCurveTo(-10, -7, 0, -7, 8, -7);
      ctx.bezierCurveTo(13, -7, 14.5, -1, 13, 4.5);
      ctx.bezierCurveTo(10, 9.5, 2, 9, -4, 7);
      ctx.bezierCurveTo(-9, 6.5, -13, 7.5, -14.5, 4);
      ctx.closePath();
      ctx.fill();

      // Creamy throat bib
      ctx.fillStyle = '#fff8ef';
      ctx.beginPath();
      ctx.ellipse(9.5, 3, 4.6, 5.2, 0.25, 0, Math.PI * 2);
      ctx.fill();

      // Near-side articulated limbs with black fox stockings
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-10, 3);
      ctx.lineTo(-12.5 + stride * 0.4, 8.8);
      ctx.moveTo(9.5, 3);
      ctx.lineTo(10 - stride * 0.4, 8.8);
      ctx.stroke();
      ctx.strokeStyle = '#1c1917';
      ctx.beginPath();
      ctx.moveTo(-12.5 + stride * 0.4, 8.8);
      ctx.lineTo(-10.5 + stride * 0.65, 14.4);
      ctx.moveTo(10 - stride * 0.4, 8.8);
      ctx.lineTo(11.5 - stride * 0.65, 14.4);
      ctx.stroke();

      // Cozy draped scarf
      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(6, -4.5);
      ctx.quadraticCurveTo(9, 0.5, 11.5, 5);
      ctx.stroke();
      ctx.strokeStyle = scarf2;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(6, -1);
      ctx.quadraticCurveTo(1, 3, -1.5, 6 + Math.sin(c.phase * 2) * 1.4);
      ctx.stroke();

      // Sculpted vulpine head
      ctx.save();
      ctx.translate(12, -5.5);
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.ellipse(0, 0, 7.6, 6.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // White cheeks & tapered muzzle
      ctx.fillStyle = '#fff8ef';
      ctx.beginPath();
      ctx.moveTo(-2, 1.5);
      ctx.quadraticCurveTo(5, 0.5, 13.8, 2);
      ctx.quadraticCurveTo(6, 5.8, -2.5, 4.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.moveTo(2, -2.6);
      ctx.lineTo(14, 1.5);
      ctx.lineTo(2, 1.8);
      ctx.closePath();
      ctx.fill();

      // Subtle dark fox tear-mark & wet nose
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.65)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(4.5, -1);
      ctx.lineTo(11, 1.4);
      ctx.stroke();
      ctx.fillStyle = '#1c1917';
      ctx.beginPath();
      ctx.arc(13.8, 1.6, 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Tall fox ears with black outer edge & warm inner fur
      const earLift = c.excited > 0 ? -2 : 0;
      ctx.fillStyle = '#1c1917';
      ctx.beginPath();
      ctx.moveTo(-5, -4.5);
      ctx.lineTo(-1.5, -15.5 + earLift);
      ctx.lineTo(2, -5.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.moveTo(-0.5, -5);
      ctx.lineTo(3.8, -16.5 + earLift);
      ctx.lineTo(5.8, -4.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(1.0, -5);
      ctx.lineTo(3.4, -12.8 + earLift);
      ctx.lineTo(4.6, -4.8);
      ctx.closePath();
      ctx.fill();

      // Hazel fox eye with slit glint
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.ellipse(3.6, -1.6, 1.65, 1.2, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(3.8, -1.6, 0.55, 1.0, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(4.2, -2.0, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    };

    const drawBunny = (
      c: CritterState,
      scarf1: string,
      groundY: number,
      posture: BunnyPosture = 'normal',
      snowColor = '#f1f5f9'
    ) => {
      if (posture === 'burrowed') {
        drawSnowMound(c.x, groundY + 13, snowColor, 22, 12);
        ctx.save();
        ctx.translate(c.x, groundY + 2);
        ctx.scale(c.facing, 1);
        const earTwitch = Math.sin(c.phase * 7) * 0.22;
        // Two realistic arctic-hare ears with black tips & cotton tail peeking out
        [
          { ox: 2, rot: -0.2 + earTwitch, len: 8.5, col: '#f8fafc' },
          { ox: 6, rot: 0.14 - earTwitch * 0.8, len: 8, col: '#e2e8f0' },
        ].forEach((ear) => {
          ctx.save();
          ctx.translate(ear.ox, 0);
          ctx.rotate(ear.rot);
          ctx.fillStyle = ear.col;
          ctx.beginPath();
          ctx.ellipse(0, -ear.len, 2.5, ear.len, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.ellipse(0, -ear.len * 1.85, 1.7, 2.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-9, 2, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.facing, 1);

      if (posture !== 'tree_perch') {
        const shadowScale = c.onGround ? 1 : Math.max(0.4, 1 - (groundY - c.y) / 120);
        ctx.fillStyle = `rgba(0,0,0,${0.22 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(0, groundY - c.y + 11.5, 12.5 * shadowScale, 3 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (posture === 'slide') {
        // Aerodynamic belly slide on snow crest with long trailing snowshoe hind feet
        ctx.translate(0, 4);
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.ellipse(-14, 4.5, 6.5, 2.2, -0.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-12, 0.5, 3.8, 0, Math.PI * 2);
        ctx.fill();
        const hareGrad = ctx.createLinearGradient(-10, -4, 12, 8);
        hareGrad.addColorStop(0, '#f8fafc');
        hareGrad.addColorStop(1, '#cbd5e1');
        ctx.fillStyle = hareGrad;
        ctx.beginPath();
        ctx.ellipse(0, 2, 13, 6.0, 0.06, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = scarf1;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(5, -2);
        ctx.lineTo(-4, 2);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(10.5, -2, 6.2, 5.2, 0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(6, -6);
        ctx.rotate(-1.28);
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.ellipse(0, -8, 2.4, 8.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.ellipse(0, -15, 1.5, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(12.2, -2.8, 1.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(16.2, -1.2, 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (posture === 'tease') {
        ctx.translate(0, -Math.abs(Math.sin(c.phase * 7)) * 3.5);
      }

      // === REALISTIC WINTER ARCTIC HARE (ЗАЯЦ-БЕЛЯК) ===
      // Cotton powder-puff tail
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-11.5, 3, 4.0, 0, Math.PI * 2);
      ctx.fill();

      // Long snowshoe hind foot & folded muscular thigh
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.ellipse(-3, 9.8, 7.2, 2.3, 0, 0, Math.PI * 2);
      ctx.fill();

      const bodyGrad = ctx.createLinearGradient(-10, -6, 9, 10);
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.6, '#f1f5f9');
      bodyGrad.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.bezierCurveTo(-13, -3, -4, -7.5, 5, -5.5);
      ctx.bezierCurveTo(10, -4, 10.5, 4, 7.5, 9);
      ctx.quadraticCurveTo(-1, 10.5, -10, 6);
      ctx.closePath();
      ctx.fill();

      // Sculpted folded hind haunch contour
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(-3.5, 4.5, 5.2, -1.1, 1.3);
      ctx.stroke();

      // Delicate foreleg paw
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(6.5, 3.5);
      ctx.lineTo(8, 10);
      ctx.lineTo(9.8, 10.2);
      ctx.stroke();

      // Subtle cozy festive ribbon scarf
      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(2.5, -3.5);
      ctx.lineTo(8.5, 2.2);
      ctx.stroke();

      // Contoured hare head with tapered cheek & nose
      ctx.save();
      ctx.translate(6.5, -6);
      if (posture === 'howl') {
        ctx.rotate(-0.42);
      }
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(0.5, 0, 6.8, 5.4, -0.1, 0, Math.PI * 2);
      ctx.fill();

      const earWiggle =
        posture === 'tease'
          ? Math.sin(c.phase * 8) * 0.32
          : Math.sin(c.phase * 3) * 0.12;

      // Far ear
      ctx.save();
      ctx.translate(1, -4.5);
      ctx.rotate(0.14 - earWiggle * 0.6);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(0, -8, 2.3, 8.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(0, -14.8, 1.6, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Near ear with authentic black arctic-hare ear tip & pink hollow
      ctx.save();
      ctx.translate(-2, -4.5);
      ctx.rotate(-0.2 + earWiggle);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, -8.5, 2.5, 8.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbcfe8';
      ctx.beginPath();
      ctx.ellipse(0, -7.8, 1.15, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(0, -15.4, 1.7, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Expressive dark hare eye with catchlight
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(2.6, -0.9, 1.5, 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(3.0, -1.3, 0.5, 0, Math.PI * 2);
      ctx.fill();

      // Twitching pink nose & delicate curved whiskers
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(6.8, 0.8, 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(5.5, 1.2);
      ctx.quadraticCurveTo(10, 0.2, 12.5, 1.5);
      ctx.moveTo(5.5, 2.0);
      ctx.quadraticCurveTo(9.5, 2.4, 12, 3.8);
      ctx.stroke();

      ctx.restore();
      ctx.restore();
    };

    const drawOwl = (c: CritterState, scarf1: string) => {
      ctx.save();
      ctx.translate(c.x, c.y);

      const flying = Math.hypot(c.vx, c.vy) > 16;
      const wingFlap = flying ? Math.sin(c.phase * 10) * 11 : 0;

      // Sculpted layered primary flight wings
      [-1, 1].forEach((side) => {
        ctx.save();
        ctx.scale(side, 1);
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        if (flying) {
          ctx.moveTo(5, -2);
          ctx.bezierCurveTo(14, -14 + wingFlap, 24, -10 + wingFlap * 0.8, 25, -2 + wingFlap * 0.5);
          ctx.bezierCurveTo(19, 3 + wingFlap * 0.3, 12, 4, 5, 4);
        } else {
          ctx.moveTo(6, -3);
          ctx.bezierCurveTo(13, -1, 13, 8, 7, 11);
          ctx.quadraticCurveTo(4, 7, 5, -3);
        }
        ctx.closePath();
        ctx.fill();
        // Dark snowy-owl barring flecks on wings
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        if (flying) {
          ctx.moveTo(12, -4 + wingFlap * 0.4);
          ctx.lineTo(17, -3 + wingFlap * 0.55);
          ctx.moveTo(14, 0 + wingFlap * 0.3);
          ctx.lineTo(20, 0 + wingFlap * 0.45);
        } else {
          ctx.moveTo(8, 2);
          ctx.lineTo(11, 3);
          ctx.moveTo(8, 6);
          ctx.lineTo(10.5, 7);
        }
        ctx.stroke();
        ctx.restore();
      });

      // Feathered teardrop owl body
      const owlGrad = ctx.createRadialGradient(-2, -4, 2, 0, 1, 15);
      owlGrad.addColorStop(0, '#ffffff');
      owlGrad.addColorStop(0.7, '#f1f5f9');
      owlGrad.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = owlGrad;
      ctx.beginPath();
      ctx.moveTo(0, -13.5);
      ctx.bezierCurveTo(9, -13.5, 11.5, -2, 8.5, 9);
      ctx.quadraticCurveTo(0, 15, -8.5, 9);
      ctx.bezierCurveTo(-11.5, -2, -9, -13.5, 0, -13.5);
      ctx.closePath();
      ctx.fill();

      // Subtle slate chest barring flecks
      ctx.fillStyle = '#64748b';
      for (let row = 0; row < 2; row++) {
        for (let col = -1; col <= 1; col++) {
          ctx.beginPath();
          ctx.ellipse(col * 3.8 + (row % 2) * 1.6, 3.5 + row * 3.6, 1.3, 0.7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Feathered raptor talons peeking beneath
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(-3.5, 12.2, 1.2, 0, Math.PI * 2);
      ctx.arc(3.5, 12.2, 1.2, 0, Math.PI * 2);
      ctx.fill();

      // Subtle festive ribbon neck accent
      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-6.8, -2.5);
      ctx.quadraticCurveTo(0, 0.2, 6.8, -2.5);
      ctx.stroke();

      // Rounded heart-shaped snowy owl facial disc
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(-3.8, -6.5, 4.6, 4.2, -0.1, 0, Math.PI * 2);
      ctx.ellipse(3.8, -6.5, 4.6, 4.2, 0.1, 0, Math.PI * 2);
      ctx.fill();

      // Feathery brow ridge
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-7.2, -9.2);
      ctx.quadraticCurveTo(-3.5, -10.5, 0, -8.2);
      ctx.quadraticCurveTo(3.5, -10.5, 7.2, -9.2);
      ctx.stroke();

      // Piercing golden-amber owl eyes
      [-3.8, 3.8].forEach((ex) => {
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(ex, -6.6, 2.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(ex, -6.6, 1.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex + 0.5, -7.1, 0.45, 0, Math.PI * 2);
        ctx.fill();
      });

      // Hooked dark raptor beak
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(-1.8, -5.2);
      ctx.lineTo(1.8, -5.2);
      ctx.lineTo(0, -1.5);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    };

    const drawCheese = (x: number, y: number, rot = 0, scale = 1) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(scale, scale);

      // Golden wedge side & top
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-7, 3);
      ctx.lineTo(8, 0);
      ctx.lineTo(-4, -5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#eab308';
      ctx.beginPath();
      ctx.moveTo(-7, 3);
      ctx.lineTo(8, 0);
      ctx.lineTo(7, 4.5);
      ctx.lineTo(-7, 6.5);
      ctx.closePath();
      ctx.fill();

      // Tiny cheese holes
      ctx.fillStyle = '#ca8a04';
      ctx.beginPath();
      ctx.arc(-2, 3.2, 1.1, 0, Math.PI * 2);
      ctx.arc(2.5, 2.2, 0.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    let cachedTreeColor = '';
    let cachedTreeCanvas: HTMLCanvasElement | null = null;

    const getRealisticSpruceSprite = (snowColor: string): HTMLCanvasElement => {
      if (cachedTreeCanvas && cachedTreeColor === snowColor) {
        return cachedTreeCanvas;
      }
      const w = 180;
      const h = 210;
      const originX = 94;
      const originY = 198;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const tctx = off.getContext('2d');
      if (tctx) {
        tctx.save();
        tctx.translate(originX, originY);

        // Deterministic pseudo-random helper for repeatable natural foliage
        let seed = 1337;
        const rand = () => {
          seed = (seed * 16807) % 2147483647;
          return (seed - 1) / 2147483646;
        };

        // Ground shadow & snow mound embracing the trunk roots
        tctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
        tctx.beginPath();
        tctx.ellipse(0, 1, 38, 6.5, 0, 0, Math.PI * 2);
        tctx.fill();

        // Textured furrowed spruce trunk with flared root base
        const trunkGrad = tctx.createLinearGradient(-10, 0, 10, 0);
        trunkGrad.addColorStop(0, '#231610');
        trunkGrad.addColorStop(0.45, '#4b3123');
        trunkGrad.addColorStop(0.75, '#3b251a');
        trunkGrad.addColorStop(1, '#1e120d');
        tctx.fillStyle = trunkGrad;
        tctx.beginPath();
        tctx.moveTo(-12, 0);
        tctx.quadraticCurveTo(-7, -14, -6, -42);
        tctx.lineTo(-4.5, -138);
        tctx.lineTo(-1, -172);
        tctx.lineTo(1.5, -172);
        tctx.lineTo(4.5, -138);
        tctx.quadraticCurveTo(7, -14, 13, 0);
        tctx.closePath();
        tctx.fill();

        // Bark ridges & knots
        tctx.strokeStyle = 'rgba(20, 11, 7, 0.65)';
        tctx.lineWidth = 1.2;
        for (let i = -4; i <= 4; i += 2) {
          tctx.beginPath();
          tctx.moveTo(i * 1.4, -3);
          tctx.quadraticCurveTo(i * 1.1 + (rand() - 0.5) * 3, -55, i * 0.7, -125);
          tctx.stroke();
        }

        // Sturdy gnarled left perch branch reaching cleanly to (-24, -115) for the Crow
        tctx.strokeStyle = '#3c261b';
        tctx.lineWidth = 4.6;
        tctx.lineCap = 'round';
        tctx.beginPath();
        tctx.moveTo(-3, -104);
        tctx.quadraticCurveTo(-14, -112, -26, -115);
        tctx.lineTo(-34, -117);
        tctx.stroke();
        // Bark highlight on perch branch
        tctx.strokeStyle = '#604130';
        tctx.lineWidth = 1.5;
        tctx.beginPath();
        tctx.moveTo(-4, -106);
        tctx.quadraticCurveTo(-15, -113, -29, -117);
        tctx.stroke();

        // Helper to draw a realistic drooping pine branchlet filled with individual needles + snow pillow
        const drawSpruceBranch = (
          bx: number,
          by: number,
          len: number,
          dir: number,
          droop: number,
          foliageColor: string,
          highlightColor: string,
          snowAmount: number
        ) => {
          const endX = bx + dir * len;
          const endY = by + droop;
          const ctrlX = bx + dir * len * 0.52;
          const ctrlY = by + droop * 0.78 + 4;

          // Inner woody twig
          tctx.strokeStyle = '#2d1c14';
          tctx.lineWidth = Math.max(1.4, len * 0.055);
          tctx.beginPath();
          tctx.moveTo(bx, by);
          tctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
          tctx.stroke();

          // Dense fan of pine needle sprays along the branch curve
          const steps = Math.max(7, Math.floor(len / 3.8));
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const mt = 1 - t;
            const px = mt * mt * bx + 2 * mt * t * ctrlX + t * t * endX;
            const py = mt * mt * by + 2 * mt * t * ctrlY + t * t * endY;
            const spread = (1 - t * 0.45) * 9.5 + 3.5;

            for (let n = 0; n < 5; n++) {
              const ang =
                (dir > 0 ? 0.25 : Math.PI - 0.25) +
                (n - 2) * 0.44 +
                (rand() - 0.5) * 0.28;
              const nLen = spread * (0.72 + rand() * 0.48);
              tctx.strokeStyle = n % 2 === 0 ? foliageColor : highlightColor;
              tctx.lineWidth = 1.55;
              tctx.beginPath();
              tctx.moveTo(px, py);
              tctx.lineTo(px + Math.cos(ang) * nLen, py + Math.sin(ang) * nLen + 2.5);
              tctx.stroke();
            }
          }

          // Hanging tiny spruce pinecone on selected mid/lower boughs
          if (len > 36 && rand() > 0.55) {
            const cx = bx + dir * len * 0.58;
            const cy = by + droop * 0.65 + 5;
            tctx.fillStyle = '#5c3a21';
            tctx.beginPath();
            tctx.ellipse(cx, cy + 3, 2.3, 4.2, dir * 0.15, 0, Math.PI * 2);
            tctx.fill();
            tctx.strokeStyle = '#3b2313';
            tctx.lineWidth = 0.8;
            tctx.stroke();
          }

          // Sculpted uneven winter snow cushion clinging on top of the branch needles
          if (snowAmount > 0.1) {
            // Soft cool underside shadow of snow clump
            tctx.fillStyle = 'rgba(176, 206, 232, 0.72)';
            tctx.beginPath();
            tctx.moveTo(bx + dir * 2, by - 2.5);
            tctx.quadraticCurveTo(
              ctrlX,
              ctrlY - 4.5 - snowAmount * 3.2,
              endX - dir * 1.5,
              endY - 1.5
            );
            tctx.quadraticCurveTo(ctrlX, ctrlY + 1.5, bx + dir * 2, by + 1);
            tctx.closePath();
            tctx.fill();

            // Crisp bright snow crest on top
            tctx.fillStyle = snowColor;
            tctx.beginPath();
            tctx.moveTo(bx + dir * 3, by - 3);
            tctx.quadraticCurveTo(
              bx + dir * len * 0.35,
              by + droop * 0.28 - 4.5 - snowAmount * 3.8,
              ctrlX,
              ctrlY - 3.8 - snowAmount * 2.8
            );
            tctx.quadraticCurveTo(
              bx + dir * len * 0.78,
              by + droop * 0.68 - 3 - snowAmount * 2.2,
              endX - dir * 2,
              endY - 2
            );
            tctx.quadraticCurveTo(ctrlX, ctrlY - 1, bx + dir * 3, by - 0.5);
            tctx.closePath();
            tctx.fill();
          }
        };

        // 1. Deep back boughs for 3D volumetric silhouette
        const tiers = [
          { y: -32, span: 58, droop: 14, snow: 0.95 },
          { y: -50, span: 52, droop: 13, snow: 0.9 },
          { y: -68, span: 46, droop: 12, snow: 0.92 },
          { y: -86, span: 40, droop: 11, snow: 0.85 },
          { y: -103, span: 33, droop: 10, snow: 0.88 },
          { y: -120, span: 27, droop: 8, snow: 0.8 },
          { y: -136, span: 21, droop: 7, snow: 0.78 },
          { y: -150, span: 15, droop: 5, snow: 0.72 },
          { y: -163, span: 10, droop: 3, snow: 0.65 },
        ];

        tiers.forEach((tier, idx) => {
          // Back shadowed side boughs
          drawSpruceBranch(0, tier.y - 2, tier.span * 0.92, -1, tier.droop, '#072218', '#0d3324', 0);
          drawSpruceBranch(0, tier.y - 2, tier.span * 0.95, 1, tier.droop, '#072218', '#0e3727', 0);

          // Main left & right evergreen boughs (skip covering the crow perch gap at idx === 4 left)
          if (idx !== 4) {
            drawSpruceBranch(
              -2,
              tier.y,
              tier.span * (0.94 + rand() * 0.1),
              -1,
              tier.droop,
              '#0e3a28',
              '#1b5a40',
              tier.snow
            );
          } else {
            // Subtle needles near the base of the perch branch so the tip stays clear for the Crow
            drawSpruceBranch(-2, tier.y + 4, 17, -1, 5, '#0e3a28', '#1b5a40', 0.45);
          }

          drawSpruceBranch(
            2,
            tier.y,
            tier.span * (0.94 + rand() * 0.1),
            1,
            tier.droop,
            '#10412d',
            '#226a4c',
            tier.snow
          );

          // Front center overlapping bough spray for dense conifer fullness
          if (idx < 7) {
            const centerDir = idx % 2 === 0 ? 1 : -1;
            drawSpruceBranch(
              centerDir * 2,
              tier.y + 3,
              tier.span * 0.52,
              centerDir,
              tier.droop * 0.85,
              '#144d35',
              '#2a7a58',
              tier.snow * 0.85
            );
          }
        });

        // Spire crown at tree top
        drawSpruceBranch(0, -171, 8, -1, -7, '#165239', '#2b7c5a', 0.7);
        drawSpruceBranch(0, -171, 8, 1, -7, '#165239', '#2b7c5a', 0.7);

        // Snow dusting right along the Crow perch branch (-12..-33, around y=-115)
        tctx.strokeStyle = snowColor;
        tctx.lineWidth = 2.6;
        tctx.lineCap = 'round';
        tctx.beginPath();
        tctx.moveTo(-11, -112.5);
        tctx.quadraticCurveTo(-20, -116, -32, -118);
        tctx.stroke();

        // Natural snowdrift mound around base of the trunk
        tctx.fillStyle = snowColor;
        tctx.beginPath();
        tctx.ellipse(-2, -1, 20, 4.5, 0, Math.PI, Math.PI * 2);
        tctx.fill();

        tctx.restore();
      }
      cachedTreeColor = snowColor;
      cachedTreeCanvas = off;
      return off;
    };

    const drawRedStarTopper = (x: number, y: number, time: number) => {
      ctx.save();
      ctx.translate(x, y);

      const pulse = 0.78 + Math.sin(time * 3.2) * 0.22;
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
      halo.addColorStop(0, `rgba(254, 202, 202, ${0.75 * pulse})`);
      halo.addColorStop(0.4, `rgba(239, 68, 68, ${0.5 * pulse})`);
      halo.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.fill();

      // Golden mount stem connecting star to the spruce tip
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, 5);
      ctx.lineTo(0, 12);
      ctx.stroke();

      // Faceted 5-pointed ruby-red star
      const outerR = 11.5;
      const innerR = 4.6;
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? outerR : innerR;
        pts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
      }

      // Draw 3D beveled triangles per point for realistic Kremlin-star depth
      for (let i = 0; i < 10; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % 10];
        ctx.fillStyle = i % 2 === 0 ? '#ef4444' : '#b91c1c';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.closePath();
        ctx.fill();
      }

      // Delicate warm gold edge + bright ruby highlight core
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#fecaca';
      ctx.beginPath();
      ctx.arc(-1, -1, 1.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const drawFairyTree = (
      treeX: number,
      taskbarTop: number,
      snowColor: string,
      time: number,
      branchSnow = 0
    ) => {
      const sprite = getRealisticSpruceSprite(snowColor);
      ctx.drawImage(sprite, Math.round(treeX - 94), Math.round(taskbarTop - 198));
      // Accumulating soft snow pillows on the spruce branches as snow falls
      if (branchSnow > 0.04) {
        const sLvl = Math.min(1, branchSnow);
        const tiers = [
          { y: -42, span: 54 },
          { y: -66, span: 45 },
          { y: -90, span: 37 },
          { y: -114, span: 29 },
          { y: -138, span: 21 },
          { y: -158, span: 13 },
        ];
        ctx.save();
        ctx.translate(treeX, taskbarTop);
        ctx.fillStyle = snowColor;
        tiers.forEach((t, idx) => {
          const wLeft = t.span * (0.45 + 0.5 * sLvl);
          const hCap = (2.2 + 5.2 * sLvl) * (1 - idx * 0.06);
          // Left bough snow pillow
          ctx.beginPath();
          ctx.ellipse(-wLeft * 0.52, t.y + 4, wLeft * 0.56, hCap, -0.18, 0, Math.PI * 2);
          ctx.fill();
          // Right bough snow pillow
          ctx.beginPath();
          ctx.ellipse(wLeft * 0.52, t.y + 4, wLeft * 0.56, hCap, 0.18, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }
      drawRedStarTopper(treeX, taskbarTop - 183, time);
    };

    const drawCrowSprite = (
      x: number,
      y: number,
      facing: number,
      wingPhase: number,
      isFlying: boolean,
      beakOpen: boolean,
      hasCheese: boolean
    ) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(facing, 1);

      const flap = isFlying ? Math.sin(wingPhase) * 13 : 0;
      const cawOpen = beakOpen ? 0.42 : 0;

      // Graduated black tail fan
      ctx.fillStyle = '#020617';
      ctx.beginPath();
      ctx.moveTo(-8, 1);
      ctx.lineTo(-24, 7.5);
      ctx.lineTo(-22.5, 3);
      ctx.lineTo(-23, -1);
      ctx.closePath();
      ctx.fill();

      // Scaled crow legs & talons clutching spruce bough
      if (!isFlying) {
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-2, 6);
        ctx.lineTo(-3, 14);
        ctx.moveTo(3, 6);
        ctx.lineTo(2, 14);
        ctx.stroke();
      }

      // Realistic hooded crow plumage: slate-ash mantle + deep glossy indigo-black body
      const crowGrad = ctx.createLinearGradient(-10, -6, 8, 8);
      crowGrad.addColorStop(0, '#475569');
      crowGrad.addColorStop(0.55, '#1e293b');
      crowGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = crowGrad;
      ctx.beginPath();
      ctx.moveTo(-11, 2);
      ctx.bezierCurveTo(-9, -6.5, 2, -7.5, 9, -2);
      ctx.bezierCurveTo(10, 4.5, 1, 8.5, -11, 4);
      ctx.closePath();
      ctx.fill();

      // Layered fanned primary wing feathers
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      if (isFlying) {
        ctx.moveTo(-4, -1);
        ctx.bezierCurveTo(-11, -17 + flap, 1, -16 + flap * 0.8, 9, -10 + flap * 0.6);
        ctx.lineTo(5, 2);
      } else {
        ctx.moveTo(-10, 2);
        ctx.bezierCurveTo(-4, -4, 6, -3, 7, 3);
        ctx.quadraticCurveTo(-2, 6, -10, 2);
      }
      ctx.closePath();
      ctx.fill();

      // Glossy iridescent feather highlight
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (isFlying) {
        ctx.moveTo(-2, -6 + flap * 0.5);
        ctx.lineTo(6, -8 + flap * 0.6);
      } else {
        ctx.moveTo(-6, 1.5);
        ctx.lineTo(3, 1.5);
      }
      ctx.stroke();

      // Contoured crow head & heavy curved corvid beak
      ctx.save();
      ctx.translate(9, -6);
      if (beakOpen) {
        ctx.rotate(-0.24);
      }

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.2, 5.2, -0.1, 0, Math.PI * 2);
      ctx.fill();

      // Curved upper & lower beak
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(4, -2.8);
      ctx.quadraticCurveTo(10.5, -2.6 - cawOpen * 2, 15.2, -0.5 - cawOpen * 4);
      ctx.lineTo(4, 0.4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(4, 0.4);
      ctx.lineTo(14.0, 1.4 + cawOpen * 5);
      ctx.lineTo(4, 2.3);
      ctx.closePath();
      ctx.fill();

      // Watchful eye with bright sky catchlight
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(2.5, -1.6, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#020617';
      ctx.beginPath();
      ctx.arc(2.8, -1.6, 0.75, 0, Math.PI * 2);
      ctx.fill();

      if (hasCheese) {
        drawCheese(14, 0.6, 0.12, 0.95);
      }

      ctx.restore();
      ctx.restore();
    };

    const drawCrow = (fable: FableState) => {
      if (fable.phase === 'IDLE') return;
      const isFlying =
        fable.phase === 'CROW_ARRIVING' || fable.phase === 'CROW_DEPARTING';
      drawCrowSprite(
        fable.crowX,
        fable.crowY,
        fable.crowFacing,
        fable.wingPhase,
        isFlying,
        fable.phase === 'CROW_CAWING',
        fable.hasCheeseInBeak
      );
    };

    const drawSnowman = (sm: SnowmanState, x: number, groundY: number, scarf1: string, scarf2: string) => {
      ctx.save();
      const dir = sm.shoveling || sm.returningHome
        ? sm.shovelDir
        : sm.side === 'left'
        ? 1
        : -1;
      const bob = Math.sin(sm.bobPhase * (sm.shoveling || sm.returningHome ? 2.2 : 1)) * 1.8;
      const lean = sm.shoveling ? dir * Math.sin(sm.shovelPhase) * 0.09 : 0;
      ctx.translate(x, groundY + bob);
      ctx.rotate(lean);

      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 12, 23, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      const gradBot = ctx.createRadialGradient(-5, -8, 4, 0, -4, 24);
      gradBot.addColorStop(0, '#ffffff');
      gradBot.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = gradBot;
      ctx.beginPath();
      ctx.arc(0, -4, 20, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = gradBot;
      ctx.beginPath();
      ctx.arc(0, -29, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(dir * 3, -33, 1.8, 0, Math.PI * 2);
      ctx.arc(dir * 3, -26, 1.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#5c4033';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      if (!sm.shoveling) {
        ctx.beginPath();
        ctx.moveTo(-dir * 13, -31);
        ctx.lineTo(-dir * 25, -24);
        ctx.stroke();
      }

      if (sm.shoveling) {
        // Snow shovel gripped with both arms and actively scooping!
        const scoop = Math.sin(sm.shovelPhase);
        const lift = Math.max(0, scoop) * 14;
        const thrust = Math.cos(sm.shovelPhase) * 6;
        const gripX = -dir * 4 + thrust * dir * 0.4;
        const gripY = -28 - lift * 0.35;
        const frontHandX = dir * 13 + thrust * dir * 0.8;
        const frontHandY = -21 - lift * 0.55;
        const bladeX = dir * 32 + thrust * dir;
        const bladeY = 6 - lift * 1.15;

        // Back twig arm to shovel D-grip
        ctx.beginPath();
        ctx.moveTo(-dir * 11, -32);
        ctx.lineTo(gripX, gripY);
        ctx.stroke();

        // Long wooden shovel shaft
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(gripX - dir * 5, gripY - 6);
        ctx.lineTo(bladeX, bladeY);
        ctx.stroke();

        // Red winter D-handle
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(gripX - dir * 5, gripY - 7, 3.6, 0, Math.PI * 2);
        ctx.stroke();

        // Shovel scoop blade (curved snow-pusher metal blade with bright rim)
        ctx.save();
        ctx.translate(bladeX, bladeY);
        ctx.rotate(dir * (0.28 - scoop * 0.32));
        const bladeGrad = ctx.createLinearGradient(-8, -8, 12, 8);
        bladeGrad.addColorStop(0, '#cbd5e1');
        bladeGrad.addColorStop(1, '#64748b');
        ctx.fillStyle = bladeGrad;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(dir * 14, -7);
        ctx.quadraticCurveTo(dir * 16, 4, dir * 12, 9);
        ctx.lineTo(0, 7);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Scoop of snow sitting on the blade during lift
        if (scoop > -0.25) {
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.ellipse(dir * 7, -4, 7.5, 4.8, 0, Math.PI, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Front twig arm gripping lower shaft
        ctx.strokeStyle = '#5c4033';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(dir * 12, -31);
        ctx.lineTo(frontHandX, frontHandY);
        ctx.stroke();
      } else {
        ctx.save();
        ctx.translate(dir * 13, -31);
        const throwAngle = sm.throwing ? -1.4 + sm.windup * 1.8 : 0.25;
        ctx.rotate(dir * throwAngle);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(dir * 16, -6);
        ctx.stroke();
        if (sm.throwing && sm.windup < 0.85) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(dir * 17, -6, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(-11, -42);
      ctx.lineTo(11, -42);
      ctx.stroke();
      ctx.strokeStyle = scarf2;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-dir * 6, -42);
      ctx.lineTo(-dir * 10, -29);
      ctx.stroke();

      ctx.fillStyle = gradBot;
      ctx.beginPath();
      ctx.arc(0, -52, 11.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(dir * 2.5 - 3.2, -55, 1.5, 0, Math.PI * 2);
      ctx.arc(dir * 2.5 + 3.2, -55, 1.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(dir * 3, -53);
      ctx.lineTo(dir * 14, -51);
      ctx.lineTo(dir * 3, -49.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(-9, -73, 18, 12, 2);
      ctx.fill();
      ctx.fillStyle = scarf1;
      ctx.fillRect(-10, -64, 20, 3);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-13, -62, 26, 2.5);

      ctx.restore();
    };

    const drawFrostSplat = (splat: FrostSplat) => {
      const alpha = Math.min(1, splat.life / 1.8) * 0.9;
      ctx.save();
      ctx.translate(splat.x, splat.y);
      ctx.globalAlpha = alpha;

      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, splat.radius * 1.35);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      grad.addColorStop(0.55, 'rgba(218, 240, 255, 0.58)');
      grad.addColorStop(1, 'rgba(186, 224, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, splat.radius * 1.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(248, 252, 255, 0.88)';
      splat.rays.forEach((ray) => {
        ctx.save();
        ctx.rotate(ray.angle);
        ctx.beginPath();
        ctx.moveTo(0, -ray.width * 0.5);
        ctx.lineTo(ray.len, 0);
        ctx.lineTo(0, ray.width * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, splat.radius * 0.42, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);

      const st = settingsRef.current;
      const minFrameMs = 1000 / st.fpsCap;
      const elapsed = now - lastTime;
      if (elapsed < minFrameMs * 0.88) return;

      const dt = Math.min(0.05, elapsed / 1000);
      lastTime = now;

      fpsFrames++;
      if (now - fpsTimer >= 500) {
        const measuredFps = Math.round((fpsFrames * 1000) / (now - fpsTimer));
        fpsFrames = 0;
        fpsTimer = now;
        const particleCount =
          simRef.current.flakes.length + simRef.current.bursts.length;
        const cpuEst = st.enabled
          ? Number(
              (
                0.45 +
                (st.fpsCap === 60 ? 0.35 : 0.15) +
                (st.snowDensity / 900) * 1.15
              ).toFixed(1)
            )
          : 0.1;

        onStatsUpdate({
          fps: measuredFps,
          activeParticles: particleCount,
          activeSplats: simRef.current.splats.length,
          estimatedCpuPercent: cpuEst,
        });
      }

      const { width: w, height: h } = simRef.current;
      ctx.clearRect(0, 0, w, h);

      if (!st.enabled) {
        return;
      }

      const currentTheme = THEMES[st.themeId];
      const taskbarTop = overlayMode ? h : h - 40;
      const groundY = overlayMode ? h - 2 : taskbarTop - 13;
      const s = simRef.current;
      const motionMult = prefersReducedMotion ? 0.3 : 1;

      frameAcc += dt * motionMult;
      syncSnowSurfaces(w, h);

      // Dynamic atmospheric wind gust layered onto base windStrength
      const liveWind =
        st.windStrength +
        Math.sin(frameAcc * 0.55) * 0.22 +
        Math.cos(frameAcc * 1.15) * 0.1;

      // Sweep accumulated snow away if mouse cursor is moving across snowdrifts
      if (st.snowCapsOnIcons && s.cursor.inside) {
        sweepSnowWithMouse(
          s.cursor.x,
          s.cursor.y,
          s.cursor.vx,
          s.cursor.vy,
          currentTheme.snowColor
        );
        // Decay cursor velocity gently between mousemove events
        s.cursor.vx *= 0.72;
        s.cursor.vy *= 0.72;
      }

      // 1. Grow & relax uneven wind-sculpted snowdrifts (fast-growing up to 100% desktop coverage!)
      if (st.snowCapsOnIcons) {
        if (st.snowDensity >= 8) {
          const blizzardFactor = (0.35 + st.snowDensity / 34) * dt * motionMult;
          const tb = s.surfaces.get('taskbar');
          if (tb) {
            const waves = 14;
            for (let k = 0; k < waves; k++) {
              const hitX = Math.random() * w;
              const waveMod = 0.72 + 0.52 * Math.sin(hitX * 0.015 + frameAcc * 0.35 + liveWind);
              depositSnowOntoSurface(tb, hitX, blizzardFactor * 4.2 * waveMod, liveWind);
            }
          }
          s.surfaces.forEach((surf, id) => {
            if (id !== 'taskbar' && Math.random() < 0.78) {
              depositSnowOntoSurface(
                surf,
                surf.x + Math.random() * surf.width,
                blizzardFactor * 2.8,
                liveWind
              );
            }
          });
        }
        s.surfaces.forEach((surf, surfId) => {
          relaxSnowDrifts(surf, liveWind, dt);
          if (surfId !== 'taskbar') {
            drawSnowSurfaceDrift(surf, currentTheme.snowColor);
          }
        });
      }

      // 2. Render Snowmen & Spruce Tree before main desktop snowpack so idle snowmen/tree can be dusted
      const fable = s.fable;
      const treeMinX = overlayMode ? 95 : 245;
      const treeMaxX = Math.max(treeMinX, w - 95);
      fable.treeX = Math.max(treeMinX, Math.min(treeMaxX, w * treeRatioRef.current));
      const tbSurf = s.surfaces.get('taskbar');
      let avgTaskbarSnow = 0;
      let maxDriftHeight = 0;
      let peakX = w * 0.5;
      if (tbSurf && tbSurf.bins.length > 0) {
        let sum = 0;
        for (let i = 0; i < tbSurf.bins.length; i++) {
          const val = tbSurf.bins[i];
          sum += val;
          if (val > maxDriftHeight) {
            maxDriftHeight = val;
            peakX = tbSurf.x + (i + 0.5) * tbSurf.binSize;
          }
        }
        avgTaskbarSnow = sum / tbSurf.bins.length;
      }

      const showSpruce =
        st.crittersEnabled &&
        (st.activeCritters.fox || st.activeCritters.wolf || st.activeCritters.bunny);
      const branchSnowFactor = Math.min(1, avgTaskbarSnow / Math.max(24, taskbarTop * 0.22));

      const midScreenHeight = taskbarTop * 0.48;
      const stopSnowHeight = taskbarTop * 0.10;
      const visibleSnowmen = st.snowmenEnabled
        ? st.monitorLayout === 'single'
          ? [s.snowmen[1]]
          : s.snowmen
        : [];

      if (st.snowmenEnabled) {
        const phraseFreq = snowmanPhraseFreqRef.current;
        const phraseList =
          snowmanPhrasesRef.current.length > 0 ? snowmanPhrasesRef.current : SNOWMAN_PHRASES;
        const nextCooldown = () =>
          phraseFreq === 'often'
            ? 5 + Math.random() * 4
            : phraseFreq === 'rare'
            ? 25 + Math.random() * 15
            : 12 + Math.random() * 8;

        snowmanPhraseCooldownRef.current -= dt;
        visibleSnowmen.forEach((sm) => {
          const homeX = sm.side === 'left' ? 68 : w - 72;
          if (sm.bubbleTimer > 0) {
            sm.bubbleTimer = Math.max(0, sm.bubbleTimer - dt);
          }

          // Random snowman phrase during idle or work (respects configured frequency)
          if (phraseFreq !== 'off' && snowmanPhraseCooldownRef.current <= 0 && sm.bubbleTimer <= 0) {
            snowmanPhraseCooldownRef.current = nextCooldown();
            sm.bubbleText = phraseList[Math.floor(Math.random() * phraseList.length)];
            sm.bubbleTimer = 4.8;
          }

          // Measure snow right at the tree (red star sits at taskbarTop - 183)
          let treeCenterSnow = 0;
          let treeZoneMaxSnow = 0;
          if (tbSurf && tbSurf.bins.length > 0) {
            for (let i = 0; i < tbSurf.bins.length; i++) {
              const bx = tbSurf.x + (i + 0.5) * tbSurf.binSize;
              const dTree = Math.abs(bx - fable.treeX);
              const bh = tbSurf.bins[i];
              if (dTree <= 60 && bh > treeCenterSnow) treeCenterSnow = bh;
              if (dTree <= 210 && bh > treeZoneMaxSnow) treeZoneMaxSnow = bh;
            }
          }

          // Start shoveling when snow reaches the star on the Christmas tree (183px above taskbar)
          if (st.snowCapsOnIcons && !sm.shoveling && treeCenterSnow >= 178) {
            sm.shoveling = true;
            sm.returningHome = false;
            sm.throwing = false;
            sm.windup = 0;
            if (phraseFreq !== 'off') {
              sm.bubbleText = phraseList[Math.floor(Math.random() * phraseList.length)];
              sm.bubbleTimer = 4.8;
            }
          }

          if (sm.shoveling) {
            if (!st.snowCapsOnIcons || treeZoneMaxSnow < stopSnowHeight) {
              sm.shoveling = false;
              sm.returningHome = false;
              sm.bubbleText = 'И так сойдёт!';
              sm.bubbleTimer = 4.2;
            } else if (tbSurf) {
              // Pick the tallest snowdrift around the tree first
              let targetX = fable.treeX;
              let bestScore = -1;
              for (let i = 0; i < tbSurf.bins.length; i += 2) {
                const bh = tbSurf.bins[i];
                if (bh < 20) continue;
                const bx = tbSurf.x + (i + 0.5) * tbSurf.binSize;
                const dTree = Math.abs(bx - fable.treeX);
                if (dTree > 220) continue;
                const distPenalty = Math.abs(bx - sm.x) * 0.08 + dTree * 0.12;
                const score = bh - distPenalty;
                if (score > bestScore) {
                  bestScore = score;
                  targetX = bx;
                }
              }

              const dx = targetX - sm.x;
              if (Math.abs(dx) > 6) {
                sm.shovelDir = Math.sign(dx);
                sm.x += sm.shovelDir * Math.min(Math.abs(dx), 108 * dt);
              }
              sm.x = Math.max(36, Math.min(w - 36, sm.x));
              sm.shovelPhase += dt * 7.4;

              // Carve a wide path ahead of the shovel blade!
              const scoopX = Math.max(0, Math.min(w, sm.x + sm.shovelDir * 24));
              const scoopRadius = 56;
              let clearedAny = false;
              let peakRemovedY = groundY;
              for (let i = 0; i < tbSurf.bins.length; i++) {
                const bx = tbSurf.x + (i + 0.5) * tbSurf.binSize;
                const dist = Math.abs(bx - scoopX);
                if (dist < scoopRadius && tbSurf.bins[i] > 6) {
                  const falloff = 1 - dist / scoopRadius;
                  const carve = Math.min(tbSurf.bins[i] - 5, 310 * dt * (0.45 + falloff * 0.85));
                  if (carve > 0) {
                    peakRemovedY = Math.min(peakRemovedY, tbSurf.y - tbSurf.bins[i] * 0.45);
                    tbSurf.bins[i] -= carve;
                    clearedAny = true;
                  }
                }
              }

              // Also lightly brush buried icons/windows near the snowman
              s.surfaces.forEach((surf, sid) => {
                if (sid === 'taskbar') return;
                if (sm.x >= surf.x - 65 && sm.x <= surf.x + surf.width + 65) {
                  for (let b = 0; b < surf.bins.length; b++) {
                    surf.bins[b] *= Math.max(0, 1 - dt * 1.35);
                  }
                }
              });

              const heave = Math.sin(sm.shovelPhase);
              if (clearedAny && heave > 0.72 && Math.random() < 0.65) {
                spawnSnowBurst(
                  scoopX,
                  Math.max(42, Math.min(groundY - 6, peakRemovedY)),
                  4,
                  currentTheme.snowColor,
                  sm.shovelDir * 115,
                  -135
                );
                const nowMs = performance.now();
                if (nowMs - s.lastBrushSoundAt > 260) {
                  s.lastBrushSoundAt = nowMs;
                  festiveAudio.playSnowBrush();
                }
              }
            }
          } else if (sm.returningHome) {
            const dx = homeX - sm.x;
            if (Math.abs(dx) <= 4) {
              sm.x = homeX;
              sm.returningHome = false;
              sm.shovelDir = Math.sign(fable.treeX - sm.x) || 1;
            } else {
              sm.shovelDir = Math.sign(dx);
              sm.x += Math.sign(dx) * 115 * dt;
            }
          } else if (!sm.throwing) {
            // Human-like uneven random stroll around the Christmas tree
            let stW = snowmanWanderRef.current[sm.side];
            if (!stW) {
              stW = { targetX: sm.x, pauseTimer: 0.4 + Math.random() * 1.4, speed: 34, init: false };
              snowmanWanderRef.current[sm.side] = stW;
            }
            const clampX = (val: number) => Math.max(72, Math.min(w - 72, val));
            const pickNewTarget = () => {
              const sideChoice = Math.random() < 0.5 ? -1 : 1;
              // Uneven random distance from the tree (sometimes close, sometimes farther away)
              const dist =
                Math.random() < 0.35
                  ? 48 + Math.random() * 38
                  : 86 + Math.random() * 115;
              stW.targetX = clampX(fable.treeX + sideChoice * dist);
              stW.speed = 26 + Math.random() * 28;
            };

            if (!stW.init) {
              pickNewTarget();
              stW.init = true;
            }
            // Gently follow if the user dragged the tree far away
            if (Math.abs(stW.targetX - fable.treeX) > 260) {
              pickNewTarget();
              stW.pauseTimer = 0;
            }

            if (stW.pauseTimer > 0) {
              stW.pauseTimer -= dt;
              if (stW.pauseTimer <= 0) {
                pickNewTarget();
              }
            } else {
              const dx = stW.targetX - sm.x;
              if (Math.abs(dx) <= 4) {
                stW.pauseTimer = 1.4 + Math.random() * 3.6;
                // Occasionally glance back toward the tree while pausing
                if (Math.random() < 0.72) {
                  sm.shovelDir = Math.sign(fable.treeX - sm.x) || 1;
                }
              } else {
                sm.shovelDir = Math.sign(dx);
                sm.x = clampX(sm.x + sm.shovelDir * stW.speed * dt);
                // Slightly livelier walk bob while strolling
                sm.bobPhase += dt * (stW.speed / 28);
              }
            }
          }
        });

        const anyoneShoveling = visibleSnowmen.some((sm) => sm.shoveling);
        if (st.snowballsEnabled && !anyoneShoveling) {
          const freqSeconds =
            st.snowballFrequency === 'rare'
              ? 10.5
              : st.snowballFrequency === 'normal'
              ? 6.2
              : 3.1;
          s.snowballTimer -= dt;
          if (s.snowballTimer <= 0) {
            s.snowballTimer = freqSeconds * (0.75 + Math.random() * 0.5);
            const chosen = visibleSnowmen[Math.floor(Math.random() * visibleSnowmen.length)];
            chosen.throwing = true;
            chosen.windup = 0.01;
          }
        }

        visibleSnowmen.forEach((sm) => {
          sm.bobPhase += dt * 1.8;
          if (sm.throwing && st.snowballsEnabled && !sm.shoveling) {
            sm.windup += dt * 2.1;
            if (sm.windup >= 1) {
              sm.throwing = false;
              sm.windup = 0;
              launchSnowballFrom(sm, w, h);
            }
          }
        });
      }

      // Draw massive smooth-gradient snowdrifts flush on the taskbar top edge
      if (st.snowCapsOnIcons && tbSurf) {
        drawSnowSurfaceDrift(tbSurf, currentTheme.snowColor);
      }

      // Keep active foreground text window clear of deep snow (only its top edge holds snow + icicles)
      if (overlayMode && activeWinRectRef.current) {
        const aw = activeWinRectRef.current;
        if (aw.width > 120 && aw.height > 80) {
          ctx.save();
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = 'rgba(0,0,0,1)';
          ctx.fillRect(aw.x, aw.y, aw.width, aw.height);
          ctx.restore();
        }
        const awSurf = s.surfaces.get('active-win-top');
        if (st.snowCapsOnIcons && awSurf) {
          drawSnowSurfaceDrift(awSurf, currentTheme.snowColor);
        }
      }

      // Spruce tree & snowmen are rendered after critters so only snowmen stand in front of the tree

      // 3. Update & Draw Natural Turbulent Snowflakes (settle onto live rising snow crests!)
      syncFlakeCount(st.snowDensity, w, h);
      for (let i = 0; i < s.flakes.length; i++) {
        const f = s.flakes[i];
        f.phase += dt * f.wobbleFreq;
        f.tilt += f.spin * dt;

        const flutter =
          Math.sin(f.phase) * 16 * f.z + Math.cos(f.phase * 0.65) * 8 * f.z;
        const windDrift = liveWind * (58 * f.z + 12);

        if (s.cursor.inside) {
          const dx = f.x - s.cursor.x;
          const dy = f.y - s.cursor.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 4600 && distSq > 4) {
            const d = Math.sqrt(distSq);
            const push = (1 - distSq / 4600) * (65 + Math.hypot(s.cursor.vx, s.cursor.vy) * 4);
            f.x += (dx / d) * push * dt;
            f.y += (dy / d) * push * 0.45 * dt;
          }
        }

        const prevY = f.y;
        f.x += (f.vx + flutter + windDrift) * dt * motionMult;
        f.y += f.vy * dt * motionMult;

        let settled = false;
        if (st.snowCapsOnIcons && f.z > 0.25) {
          s.surfaces.forEach((surf, surfId) => {
            if (settled) return;
            if (f.x >= surf.x && f.x <= surf.x + surf.width) {
              const bin = Math.min(
                surf.bins.length - 1,
                Math.max(0, Math.floor((f.x - surf.x) / surf.binSize))
              );
              const crestY = surf.y - surf.bins[bin];
              const hitCondition =
                surfId === 'taskbar'
                  ? f.y >= crestY - 2 && surf.bins[bin] < surf.maxHeight - 1
                  : prevY <= crestY + 4 && f.y >= crestY - 2;
              if (hitCondition) {
                depositSnowOntoSurface(surf, f.x, 2.35 + f.r * 1.15, liveWind);
                settled = true;
              }
            }
          });
        }

        if (settled || f.y > taskbarTop + 4) {
          f.y = -6 - Math.random() * 14;
          f.x = Math.random() * w;
        }
        if (f.x > w + 12) f.x = -10;
        if (f.x < -12) f.x = w + 10;

        drawNaturalSnowflake(f);
      }

      // 3. Taskbar Garlands
      if (st.garlandsEnabled) {
        const palette = GARLAND_PALETTES[st.garlandMode];
        const mCount =
          st.monitorLayout === 'single' ? 1 : st.monitorLayout === 'dual' ? 2 : 3;
        const monW = w / mCount;

        for (let m = 0; m < mCount; m++) {
          const startX = m * monW + 6;
          const endX = (m + 1) * monW - 6;
          const span = endX - startX;
          const arcs = Math.max(3, Math.round(span / 135));
          const arcW = span / arcs;

          ctx.save();
          ctx.strokeStyle = palette.wireColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let a = 0; a < arcs; a++) {
            const x0 = startX + a * arcW;
            const x1 = x0 + arcW;
            const mx = (x0 + x1) * 0.5;
            ctx.moveTo(x0, taskbarTop - 2);
            ctx.quadraticCurveTo(mx, taskbarTop + 13, x1, taskbarTop - 2);
          }
          ctx.stroke();

          const bulbsPerArc = 6;
          for (let a = 0; a < arcs; a++) {
            const x0 = startX + a * arcW;
            for (let b = 1; b < bulbsPerArc; b++) {
              const t = b / bulbsPerArc;
              const bx = x0 + arcW * t;
              const sag = 4 * t * (1 - t) * 7.5;
              const sway =
                s.cursor.inside && Math.abs(s.cursor.y - taskbarTop) < 55
                  ? Math.sin(frameAcc * 8 + b) *
                    Math.max(0, 1 - Math.abs(s.cursor.x - bx) / 90) *
                    3
                  : 0;
              const by = taskbarTop - 1 + sag;

              const color = palette.bulbs[(a * bulbsPerArc + b) % palette.bulbs.length];
              const twinkle =
                0.55 + 0.45 * Math.sin(frameAcc * 3.1 + a * 1.7 + b * 0.95);
              const alpha = twinkle * st.garlandBrightness;

              const glow = ctx.createRadialGradient(bx + sway, by + 3, 0, bx + sway, by + 3, 14);
              glow.addColorStop(0, `${color}aa`);
              glow.addColorStop(1, `${color}00`);
              ctx.globalAlpha = alpha * 0.85;
              ctx.fillStyle = glow;
              ctx.beginPath();
              ctx.arc(bx + sway, by + 3, 14, 0, Math.PI * 2);
              ctx.fill();

              ctx.globalAlpha = 0.4 + alpha * 0.6;
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.ellipse(bx + sway, by + 3, 3.1, 4.3, sway * 0.08, 0, Math.PI * 2);
              ctx.fill();

              ctx.globalAlpha = alpha;
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.arc(bx + sway, by + 2.5, 1.1, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }
      }

      // 4. Paw prints
      for (let i = s.pawPrints.length - 1; i >= 0; i--) {
        const p = s.pawPrints[i];
        p.life -= dt;
        if (p.life <= 0) {
          s.pawPrints.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = (p.life / 2.5) * 0.45;
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
        ctx.arc(p.x + p.facing * 2.4, p.y - 1.2, 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Interactive Critters (riding atop rising snowdrifts!)
      if (st.crittersEnabled) {
        const surfaceYAt = (xPos: number) =>
          st.snowCapsOnIcons
            ? Math.max(46, groundY - Math.max(0, getDriftHeightAt('taskbar', xPos) - 8) * 0.92)
            : groundY;
        const foxGroundY = surfaceYAt(s.fox.x);
        const wolfGroundY = surfaceYAt(s.wolf.x);
        const bunnyGroundY = surfaceYAt(s.bunny.x);

        s.cursor.idleTime += dt;
        const play = st.critterPlayfulness;
        const mouseInCritterZone =
          s.cursor.inside && s.cursor.y >= Math.min(taskbarTop, surfaceYAt(s.cursor.x)) - 175;
        const cursorActive = mouseInCritterZone && s.cursor.idleTime < 7.5 && play > 0.1;

        const perchX = fable.treeX - 24;
        const perchY = taskbarTop - 129;
        const sitX = fable.treeX - 42;
        if (fable.bubbleTimer > 0) {
          fable.bubbleTimer = Math.max(0, fable.bubbleTimer - dt);
        }

        const treeAccessible = !st.snowCapsOnIcons || avgTaskbarSnow < 145;
        if (!st.activeCritters.fox || !treeAccessible) {
          fable.phase = 'IDLE';
          fable.foxSitting = false;
          fable.foxLookingUp = false;
        }

        // Update Fox & Crow Fable when Fox is active and tree is not buried in deep drifts
        if (st.activeCritters.fox) {
          if (cursorActive) {
            fable.foxSitting = false;
            fable.foxLookingUp = false;
            if (fable.phase !== 'IDLE' && fable.phase !== 'CROW_DEPARTING') {
              fable.phase = 'CROW_DEPARTING';
              fable.timer = 0;
              fable.crowFacing = 1;
            }
          }

          if (fable.phase === 'IDLE') {
            fable.foxSitting = false;
            fable.foxLookingUp = false;
            if (!cursorActive && treeAccessible) {
              fable.cooldown -= dt;
              if (fable.cooldown <= 0) {
                fable.phase = 'CROW_ARRIVING';
                fable.timer = 0;
                fable.crowX = w + 36;
                fable.crowY = Math.max(40, perchY - 72);
                fable.crowFacing = -1;
                fable.wingPhase = 0;
                fable.cawPlayed = false;
                fable.hasCheeseInBeak = true;
              }
            }
          } else if (fable.phase === 'CROW_ARRIVING') {
            fable.wingPhase += dt * 13;
            const dx = perchX - fable.crowX;
            const dy = perchY - fable.crowY;
            const dist = Math.hypot(dx, dy);
            const speed = 175;
            if (dist <= speed * dt + 3) {
              fable.crowX = perchX;
              fable.crowY = perchY;
              fable.crowFacing = -1;
              fable.phase = 'FOX_SITTING';
              fable.timer = 0;
            } else {
              fable.crowX += (dx / dist) * speed * dt;
              fable.crowY += (dy / dist) * speed * dt;
              fable.crowFacing = dx >= 0 ? 1 : -1;
            }
          } else if (fable.phase === 'FOX_SITTING') {
            fable.timer += dt;
            if (Math.abs(s.fox.x - sitX) < 12 && fable.timer >= 0.65) {
              fable.phase = 'CROW_CAWING';
              fable.timer = 0;
              fable.cawPlayed = false;
            }
          } else if (fable.phase === 'CROW_CAWING') {
            fable.timer += dt;
            if (!fable.cawPlayed) {
              fable.cawPlayed = true;
              festiveAudio.playCrowCaw();
              fable.bubbleText = 'Кар-р!';
              fable.bubbleTarget = 'crow';
              fable.bubbleTimer = 1.2;
            }
            if (fable.timer >= 0.48) {
              fable.hasCheeseInBeak = false;
              fable.cheeseX = fable.crowX - 14;
              fable.cheeseY = fable.crowY + 2;
              fable.cheeseVy = 15;
              fable.cheeseRot = -0.15;
              fable.phase = 'CHEESE_FALLING';
              fable.timer = 0;
            }
          } else if (fable.phase === 'CHEESE_FALLING') {
            fable.timer += dt;
            fable.cheeseVy += 420 * dt;
            fable.cheeseY += fable.cheeseVy * dt;
            fable.cheeseRot += 2.6 * dt;
            const catchX = s.fox.x + s.fox.facing * 15;
            fable.cheeseX += (catchX - fable.cheeseX) * Math.min(1, dt * 4.5);

            if (fable.cheeseY >= foxGroundY - 46 && s.fox.onGround && fable.timer < 1.2) {
              s.fox.vy = -105;
              s.fox.onGround = false;
            }

            if (fable.cheeseY >= s.fox.y - 3) {
              fable.phase = 'FOX_EATING';
              fable.timer = 0;
              s.fox.excited = 1.4;
              festiveAudio.playCheeseEat();
              spawnSnowBurst(s.fox.x + s.fox.facing * 14, s.fox.y - 4, 14, '#fde047');
              fable.bubbleText = 'Ам!';
              fable.bubbleTarget = 'fox';
              fable.bubbleTimer = 1.25;
            }
          } else if (fable.phase === 'FOX_EATING') {
            fable.timer += dt;
            if (fable.timer >= 0.95) {
              fable.phase = 'CROW_DEPARTING';
              fable.timer = 0;
              fable.crowFacing = 1;
              fable.foxSitting = false;
              fable.foxLookingUp = false;
            }
          } else if (fable.phase === 'CROW_DEPARTING') {
            fable.wingPhase += dt * 14;
            fable.crowX += 175 * dt;
            fable.crowY -= 92 * dt;
            if (fable.crowX > w + 48 || fable.crowY < -40) {
              fable.phase = 'IDLE';
              fable.timer = 0;
              // Keep animals roaming freely across the snow; crow visits periodically
              fable.cooldown = 28 + Math.random() * 17;
            }
          }

          // Update Fox movement based on cursor zone vs. Fable
          const fox = s.fox;
          fox.excited = Math.max(0, fox.excited - dt);
          fox.pounceCooldown = Math.max(0, fox.pounceCooldown - dt);

          const dx = s.cursor.inside ? s.cursor.x - fox.x : 0;
          const dy = s.cursor.inside ? s.cursor.y - fox.y : 0;
          const absDx = Math.abs(dx);

          if (cursorActive) {
            fox.curled = false;
            fable.foxSitting = false;
            fable.foxLookingUp = false;
            if (absDx > 24) {
              const targetSpeed = Math.sign(dx) * (95 + play * 130);
              fox.vx += (targetSpeed - fox.vx) * Math.min(1, dt * 6);
              fox.facing = Math.sign(dx);
            } else {
              fox.vx *= 0.85;
              if (
                fox.onGround &&
                fox.pounceCooldown <= 0 &&
                dy < -24 &&
                dy > -165 &&
                Math.random() < 0.08 * play
              ) {
                fox.vy = -210 - play * 80;
                fox.onGround = false;
                fox.pounceCooldown = 1.6;
                fox.excited = 1.0;
                festiveAudio.playCritterChirrup('fox');
              }
            }
          } else if (
            fable.phase === 'CROW_ARRIVING' ||
            fable.phase === 'FOX_SITTING' ||
            fable.phase === 'CROW_CAWING' ||
            fable.phase === 'CHEESE_FALLING' ||
            fable.phase === 'FOX_EATING'
          ) {
            fox.curled = false;
            const toTreeDx = sitX - fox.x;
            if (Math.abs(toTreeDx) > 9 && fable.phase !== 'FOX_EATING') {
              fable.foxSitting = false;
              fable.foxLookingUp = false;
              const runSpeed = Math.sign(toTreeDx) * 135;
              fox.vx += (runSpeed - fox.vx) * Math.min(1, dt * 7);
              fox.facing = Math.sign(toTreeDx);
            } else {
              fox.vx *= 0.65;
              if (Math.abs(fox.vx) < 4) fox.vx = 0;
              fox.facing = 1;
              fable.foxSitting = true;
              fable.foxLookingUp =
                fable.phase === 'FOX_SITTING' ||
                fable.phase === 'CROW_CAWING' ||
                fable.phase === 'CHEESE_FALLING';
            }
          } else {
            fox.curled = false;
            fable.foxSitting = false;
            fable.foxLookingUp = false;
            const sniffPulse = Math.sin(frameAcc * 1.4) > 0.78;
            if (sniffPulse) {
              fox.vx *= 0.85;
            } else {
              if (fox.x < 95) fox.facing = 1;
              if (fox.x > w - 115) fox.facing = -1;
              fox.vx = fox.facing * 88;
            }
          }

          fox.x += fox.vx * dt;
          fox.x = Math.max(85, Math.min(w - 95, fox.x));
          if (!fox.onGround) {
            fox.vy += 640 * dt;
            fox.y += fox.vy * dt;
            if (fox.y >= foxGroundY) {
              fox.y = foxGroundY;
              fox.vy = 0;
              fox.onGround = true;
              spawnSnowBurst(fox.x, foxGroundY + 10, 4);
            }
          } else {
            fox.y += (foxGroundY - fox.y) * Math.min(1, dt * 12);
          }
          fox.phase += dt * (2.5 + Math.abs(fox.vx) * 0.05);
          drawFox(
            fox,
            currentTheme.scarfPrimary,
            currentTheme.scarfSecondary,
            foxGroundY,
            fable.foxSitting,
            fable.foxLookingUp
          );
        }

        // Rotating autonomous animations for Wolf & Bunny outside the lower cursor zone!
        const wb = s.wbScene;
        if (wb.bubbleWolfTimer > 0) wb.bubbleWolfTimer = Math.max(0, wb.bubbleWolfTimer - dt);
        if (wb.bubbleBunnyTimer > 0) wb.bubbleBunnyTimer = Math.max(0, wb.bubbleBunnyTimer - dt);
        if (wb.guardBubbleTimer > 0) wb.guardBubbleTimer = Math.max(0, wb.guardBubbleTimer - dt);

        const plentyOfSnow = st.snowCapsOnIcons && (avgTaskbarSnow >= 2.2 || st.snowDensity >= 75);

        const resetWBSceneTo = (nextMode: WBSceneMode) => {
          wb.mode = nextMode;
          wb.timer = 0;
          wb.subPhase = 0;
          wb.subTimer = 0;
          wb.wolfPosture = 'normal';
          wb.bunnyPosture = 'normal';
          wb.toyBallActive = false;
          wb.guardCrowActive = false;
          wb.audioTriggered = false;

          if (nextMode === 'chase') wb.duration = 5.4;
          else if (nextMode === 'burrow_snow') {
            wb.duration = 6.2;
            wb.burrower = wb.burrower === 'bunny' ? 'wolf' : 'bunny';
            wb.snowX = Math.max(170, Math.min(w - 230, w * (0.28 + Math.random() * 0.25)));
          } else if (nextMode === 'tree_scare') {
            wb.duration = 6.2;
            wb.climber = wb.climber === 'bunny' ? 'wolf' : 'bunny';
          } else if (nextMode === 'bunny_tease') {
            wb.duration = 5.6;
          } else if (nextMode === 'snowball_toss') {
            wb.duration = 6.4;
            wb.toyBallTarget = 'wolf';
          } else if (nextMode === 'howl_chorus') {
            wb.duration = 5.2;
          } else if (nextMode === 'leapfrog_slide') {
            wb.duration = 5.6;
          }
        };

        if (cursorActive) {
          wb.wolfPosture = 'normal';
          wb.bunnyPosture = 'normal';
          wb.toyBallActive = false;
          wb.guardCrowActive = false;
          if (wb.mode !== 'chase') {
            wb.mode = 'chase';
            wb.timer = 0;
          }
        } else if (st.activeCritters.wolf && st.activeCritters.bunny) {
          wb.timer += dt;
          wb.subTimer += dt;

          // Update Toy Snowball physics if active
          if (wb.mode === 'snowball_toss' && wb.toyBallActive) {
            wb.toyBallVy += 480 * dt;
            wb.toyBallX += wb.toyBallVx * dt;
            wb.toyBallY += wb.toyBallVy * dt;
            const ballGround = surfaceYAt(wb.toyBallX);
            if (wb.toyBallY >= ballGround + 4) {
              wb.toyBallY = ballGround + 4;
              const goingToWolf = wb.toyBallVx > 0;
              wb.toyBallTarget = goingToWolf ? 'bunny' : 'wolf';
              const destX = goingToWolf ? s.bunny.x : s.wolf.x;
              const flightT = 0.72;
              wb.toyBallVx = (destX - wb.toyBallX) / flightT;
              wb.toyBallVy = -200;
              spawnSnowBurst(wb.toyBallX, ballGround + 6, 5, '#e0f2fe');
            }
          }

          // Update Guard Crow if active (tree_scare or finishing flight out)
          if (wb.guardCrowActive) {
            wb.guardWingPhase += dt * 15;
            const perchTreeX = fable.treeX + 20;
            const perchTreeY = taskbarTop - 86;
            if (wb.mode === 'tree_scare' && wb.subPhase === 1) {
              const targetCX = perchTreeX + 24;
              const targetCY = perchTreeY - 12;
              const dx = targetCX - wb.guardCrowX;
              const dy = targetCY - wb.guardCrowY;
              const dist = Math.hypot(dx, dy);
              if (dist < 10) {
                wb.subPhase = 2;
                wb.subTimer = 0;
                wb.guardCrowFacing = -1;
                festiveAudio.playCrowCaw();
                wb.guardBubble = 'Кар-р! Кыш!';
                wb.guardBubbleTimer = 1.4;
              } else {
                wb.guardCrowX += (dx / dist) * 230 * dt;
                wb.guardCrowY += (dy / dist) * 230 * dt;
                wb.guardCrowFacing = dx >= 0 ? 1 : -1;
              }
            } else if (wb.mode === 'tree_scare' && wb.subPhase === 2) {
              wb.guardCrowX = perchTreeX + 22 + Math.sin(frameAcc * 14) * 3;
              wb.guardCrowY = perchTreeY - 12 + Math.cos(frameAcc * 12) * 3;
            } else {
              wb.guardCrowFacing = 1;
              wb.guardCrowX += 210 * dt;
              wb.guardCrowY -= 110 * dt;
              if (wb.guardCrowX > w + 48 || wb.guardCrowY < -40) {
                wb.guardCrowActive = false;
              }
            }
          }

          // Advance to next varied animation scene when current finishes
          if (wb.timer >= wb.duration) {
            const cycle: WBSceneMode[] = [
              'burrow_snow',
              'tree_scare',
              'bunny_tease',
              'snowball_toss',
              'howl_chorus',
              'leapfrog_slide',
              'chase',
            ];
            let picked: WBSceneMode = 'chase';
            for (let attempt = 0; attempt < cycle.length; attempt++) {
              const cand = cycle[(wb.queueIndex + attempt) % cycle.length];
              if (cand === 'burrow_snow' && !plentyOfSnow) continue;
              if (cand === 'tree_scare' && (fable.phase !== 'IDLE' || !treeAccessible)) continue;
              picked = cand;
              wb.queueIndex = (wb.queueIndex + attempt + 1) % cycle.length;
              break;
            }
            resetWBSceneTo(picked);
          }
        }

        if (st.activeCritters.wolf) {
          const wolf = s.wolf;
          wolf.excited = Math.max(0, wolf.excited - dt);
          wolf.pounceCooldown = Math.max(0, wolf.pounceCooldown - dt);

          const dx = s.cursor.inside ? s.cursor.x - wolf.x : 0;
          const dy = s.cursor.inside ? s.cursor.y - wolf.y : 0;
          const absDx = Math.abs(dx);

          if (cursorActive) {
            wb.wolfPosture = 'normal';
            if (absDx > 38) {
              const targetSpeed = Math.sign(dx) * (105 + play * 140);
              wolf.vx += (targetSpeed - wolf.vx) * Math.min(1, dt * 5.2);
              wolf.facing = Math.sign(dx);
            } else {
              wolf.vx *= 0.84;
              if (
                wolf.onGround &&
                wolf.pounceCooldown <= 0 &&
                dy < -20 &&
                dy > -175 &&
                Math.random() < 0.07 * play
              ) {
                wolf.vy = -225 - play * 80;
                wolf.onGround = false;
                wolf.pounceCooldown = 1.9;
                wolf.excited = 1.1;
                festiveAudio.playCritterChirrup('wolf');
              }
            }
          } else if (st.activeCritters.bunny) {
            // Execute active scene behavior for Wolf
            if (wb.mode === 'chase') {
              wb.wolfPosture = 'normal';
              const chaseDx = s.bunny.x - wolf.x;
              const chaseDist = Math.abs(chaseDx);
              if (chaseDist > 22) {
                const chaseSpeed = Math.sign(chaseDx) * (128 + play * 82);
                wolf.vx += (chaseSpeed - wolf.vx) * Math.min(1, dt * 4.8);
                wolf.facing = Math.sign(chaseDx);
              } else {
                wolf.vx *= 0.85;
              }
              if (
                wolf.onGround &&
                wolf.pounceCooldown <= 0 &&
                chaseDist < 68 &&
                chaseDist > 24 &&
                Math.random() < 0.035
              ) {
                wolf.vy = -175;
                wolf.onGround = false;
                wolf.pounceCooldown = 1.8;
                wolf.excited = 0.9;
              }
            } else if (wb.mode === 'burrow_snow') {
              if (wb.burrower === 'wolf') {
                const toSnow = wb.snowX - wolf.x;
                if (wb.subPhase === 0) {
                  wb.wolfPosture = 'normal';
                  if (Math.abs(toSnow) > 16) {
                    wolf.vx = Math.sign(toSnow) * 145;
                    wolf.facing = Math.sign(toSnow);
                  } else {
                    wolf.vx = 0;
                    wolf.vy = -165;
                    wolf.onGround = false;
                    wb.subPhase = 1;
                    wb.subTimer = 0;
                  }
                } else if (wb.subPhase === 1) {
                  if (wolf.onGround) {
                    wb.wolfPosture = 'burrowed';
                    wolf.vx = 0;
                    if (Math.random() < 0.09) spawnSnowBurst(wolf.x, wolfGroundY + 4, 2, currentTheme.snowColor);
                    if (wb.subTimer > 3.2) {
                      wb.subPhase = 2;
                      wb.subTimer = 0;
                      wb.wolfPosture = 'normal';
                      wolf.vy = -215;
                      wolf.onGround = false;
                      spawnSnowBurst(wolf.x, wolfGroundY + 8, 18, currentTheme.snowColor);
                      wb.bubbleWolf = 'Фр-р!';
                      wb.bubbleWolfTimer = 1.1;
                    }
                  }
                } else {
                  wb.wolfPosture = 'normal';
                  wolf.vx = wolf.facing * 65;
                }
              } else {
                // Wolf looks for burrowed Bunny, sniffing the mound!
                const lookX = s.bunny.x - 42;
                const toLook = lookX - wolf.x;
                if (Math.abs(toLook) > 14) {
                  wb.wolfPosture = 'normal';
                  wolf.vx = Math.sign(toLook) * 120;
                  wolf.facing = Math.sign(toLook);
                } else {
                  wolf.vx = 0;
                  wolf.facing = Math.sign(s.bunny.x - wolf.x) || 1;
                  wb.wolfPosture = wb.subPhase === 1 ? 'sniff' : 'normal';
                  if (wb.subPhase === 1 && !wb.audioTriggered && wb.subTimer > 1.2) {
                    wb.audioTriggered = true;
                    wb.bubbleWolf = 'Где заяц?';
                    wb.bubbleWolfTimer = 1.4;
                  }
                }
              }
            } else if (wb.mode === 'tree_scare') {
              const treeJumpX = fable.treeX + 26;
              if (wb.climber === 'wolf') {
                if (wb.subPhase === 0) {
                  const toBase = treeJumpX + 24 - wolf.x;
                  if (Math.abs(toBase) > 12 && wolf.y >= wolfGroundY - 2) {
                    wb.wolfPosture = 'normal';
                    wolf.vx = Math.sign(toBase) * 145;
                    wolf.facing = Math.sign(toBase);
                  } else {
                    wb.wolfPosture = 'tree_perch';
                    wolf.facing = -1;
                    wolf.vx += (treeJumpX - wolf.x) * Math.min(1, dt * 6);
                    wolf.y += (taskbarTop - 86 - wolf.y) * Math.min(1, dt * 6);
                    wolf.onGround = false;
                    if (Math.abs(wolf.y - (taskbarTop - 86)) < 8) {
                      wb.subPhase = 1;
                      wb.subTimer = 0;
                      wb.guardCrowActive = true;
                      wb.guardCrowX = w + 32;
                      wb.guardCrowY = 36;
                      spawnSnowBurst(treeJumpX, taskbarTop - 86, 10, currentTheme.snowColor);
                    }
                  }
                } else if (wb.subPhase === 1) {
                  wb.wolfPosture = 'tree_perch';
                  wolf.vx = 0;
                  wolf.y = taskbarTop - 86;
                  wolf.onGround = false;
                } else if (wb.subPhase === 2) {
                  wb.wolfPosture = 'tree_perch';
                  wolf.vx = 0;
                  wolf.y = taskbarTop - 86;
                  wolf.onGround = false;
                  if (wb.subTimer > 0.65) {
                    wb.subPhase = 3;
                    wb.subTimer = 0;
                    wb.wolfPosture = 'normal';
                    wolf.vx = -95;
                    wolf.vy = -120;
                    wolf.onGround = false;
                    wb.bubbleWolf = 'Ой-ой!';
                    wb.bubbleWolfTimer = 1.2;
                  }
                } else {
                  wb.wolfPosture = 'normal';
                }
              } else {
                const watchX = fable.treeX - 58;
                const dWatch = watchX - wolf.x;
                wb.wolfPosture = Math.abs(dWatch) > 12 ? 'normal' : 'howl';
                if (Math.abs(dWatch) > 12) {
                  wolf.vx = Math.sign(dWatch) * 115;
                  wolf.facing = Math.sign(dWatch);
                } else {
                  wolf.vx = 0;
                  wolf.facing = 1;
                }
              }
            } else if (wb.mode === 'bunny_tease') {
              const targetX = s.bunny.x - Math.sign(s.bunny.x - wolf.x || 1) * 95;
              if (wb.subPhase === 0) {
                wb.wolfPosture = 'normal';
                const d = targetX - wolf.x;
                if (Math.abs(d) > 14) {
                  wolf.vx = Math.sign(d) * 110;
                  wolf.facing = Math.sign(d);
                } else {
                  wolf.vx = 0;
                  wolf.facing = Math.sign(s.bunny.x - wolf.x) || 1;
                }
                if (wb.subTimer >= 2.0) {
                  wb.subPhase = 1;
                  wb.subTimer = 0;
                  wolf.vx = wolf.facing * 240;
                  wolf.vy = -190;
                  wolf.onGround = false;
                  festiveAudio.playCritterChirrup('wolf');
                }
              } else if (wb.subPhase === 1) {
                if (wolf.onGround && wb.subTimer > 0.3) {
                  wb.wolfPosture = 'faceplant';
                  wolf.vx = 0;
                  if (!wb.audioTriggered) {
                    wb.audioTriggered = true;
                    spawnSnowBurst(wolf.x + wolf.facing * 14, wolfGroundY + 10, 12, currentTheme.snowColor);
                    wb.bubbleWolf = 'Бух!';
                    wb.bubbleWolfTimer = 1.25;
                  }
                  if (wb.subTimer > 2.2) {
                    wb.subPhase = 2;
                    wb.subTimer = 0;
                    wb.wolfPosture = 'normal';
                  }
                }
              } else {
                wb.wolfPosture = 'normal';
                wolf.vx *= 0.85;
              }
            } else if (wb.mode === 'snowball_toss') {
              wb.wolfPosture = 'normal';
              const standX = Math.max(160, w * 0.34);
              const d = standX - wolf.x;
              if (Math.abs(d) > 12) {
                wolf.vx = Math.sign(d) * 130;
                wolf.facing = Math.sign(d);
              } else {
                wolf.vx = 0;
                wolf.facing = 1;
                if (!wb.toyBallActive && Math.abs(s.bunny.x - Math.min(w - 190, standX + 185)) < 25) {
                  wb.toyBallActive = true;
                  wb.toyBallX = wolf.x + 18;
                  wb.toyBallY = wolfGroundY - 4;
                  wb.toyBallVx = (s.bunny.x - wb.toyBallX) / 0.72;
                  wb.toyBallVy = -205;
                  wb.bubbleWolf = 'Лови!';
                  wb.bubbleWolfTimer = 1.1;
                }
                if (
                  wb.toyBallActive &&
                  Math.abs(wb.toyBallX - wolf.x) < 28 &&
                  wb.toyBallVy > 0 &&
                  wolf.onGround
                ) {
                  wolf.vy = -125;
                  wolf.onGround = false;
                }
              }
            } else if (wb.mode === 'howl_chorus') {
              const spotX = Math.max(180, fable.treeX - 165);
              const d = spotX - wolf.x;
              if (Math.abs(d) > 12) {
                wb.wolfPosture = 'normal';
                wolf.vx = Math.sign(d) * 125;
                wolf.facing = Math.sign(d);
              } else {
                wolf.vx = 0;
                wolf.facing = 1;
                wb.wolfPosture = 'howl';
                if (!wb.audioTriggered && wb.subTimer > 0.6) {
                  wb.audioTriggered = true;
                  festiveAudio.playWolfHowl();
                  wb.bubbleWolf = 'Ау-у-у!';
                  wb.bubbleWolfTimer = 1.8;
                }
              }
            } else if (wb.mode === 'leapfrog_slide') {
              wb.wolfPosture = 'normal';
              const anchorX = Math.max(210, Math.min(w - 260, w * 0.44));
              const d = anchorX - wolf.x;
              if (Math.abs(d) > 12) {
                wolf.vx = Math.sign(d) * 125;
                wolf.facing = Math.sign(d);
              } else {
                wolf.vx = 0;
                wolf.facing = Math.sign(s.bunny.x - wolf.x) || 1;
              }
            }
          } else {
            wb.wolfPosture = 'normal';
            if (Math.abs(wolf.vx) < 16) wolf.vx = wolf.facing * 54;
            if (wolf.x < 105) wolf.facing = 1;
            if (wolf.x > w - 115) wolf.facing = -1;
            wolf.vx = wolf.facing * 54;
          }

          wolf.x += wolf.vx * dt;
          wolf.x = Math.max(90, Math.min(w - 100, wolf.x));
          if (wb.wolfPosture === 'tree_perch') {
            // Stay perched on the spruce bough until chased off!
          } else if (!wolf.onGround) {
            wolf.vy += 650 * dt;
            wolf.y += wolf.vy * dt;
            if (wolf.y >= wolfGroundY - 1) {
              wolf.y = wolfGroundY - 1;
              wolf.vy = 0;
              wolf.onGround = true;
              spawnSnowBurst(wolf.x, wolfGroundY + 10, 5);
            }
          } else {
            wolf.y += (wolfGroundY - 1 - wolf.y) * Math.min(1, dt * 12);
          }
          wolf.phase += dt * (2.6 + Math.abs(wolf.vx) * 0.045);
          drawWolf(
            wolf,
            currentTheme.scarfPrimary,
            currentTheme.scarfSecondary,
            wolfGroundY,
            wb.wolfPosture,
            currentTheme.snowColor
          );
          if (wb.bubbleWolfTimer > 0 && wb.bubbleWolf) {
            drawSpeechBubble(wolf.x, wolf.y - 30, wb.bubbleWolf, wb.bubbleWolfTimer);
          }
        }

        if (st.activeCritters.bunny) {
          const b = s.bunny;
          b.pounceCooldown = Math.max(0, b.pounceCooldown - dt);
          const dx = s.cursor.inside ? s.cursor.x - b.x : 0;

          if (cursorActive) {
            wb.bunnyPosture = 'normal';
            if (b.onGround && b.pounceCooldown <= 0 && Math.abs(dx) > 36) {
              b.facing = Math.sign(dx);
              b.vx = b.facing * (70 + play * 75);
              b.vy = -(135 + Math.random() * 55);
              b.onGround = false;
              b.pounceCooldown = 0.45 + Math.random() * 0.35;
              s.pawPrints.push({ x: b.x, y: bunnyGroundY + 10, life: 2.5, facing: b.facing });
            }
          } else if (st.activeCritters.wolf) {
            if (wb.mode === 'chase') {
              wb.bunnyPosture = 'normal';
              if (b.onGround && b.pounceCooldown <= 0) {
                const awayFromWolf = b.x - s.wolf.x;
                const absWolf = Math.abs(awayFromWolf);
                if (absWolf < 280) {
                  let fleeDir = awayFromWolf >= 0 ? 1 : -1;
                  let vault = false;
                  if ((b.x < 145 && fleeDir < 0) || (b.x > w - 155 && fleeDir > 0)) {
                    fleeDir = -fleeDir;
                    vault = true;
                  }
                  b.facing = fleeDir;
                  b.vx = b.facing * (128 + play * 70);
                  b.vy = vault ? -205 : -(145 + Math.random() * 40);
                  b.onGround = false;
                  b.pounceCooldown = 0.25 + Math.random() * 0.2;
                  s.pawPrints.push({ x: b.x, y: bunnyGroundY + 10, life: 2.5, facing: b.facing });
                } else if (Math.random() < 0.04) {
                  b.facing = b.x < 140 ? 1 : b.x > w - 140 ? -1 : Math.random() < 0.5 ? 1 : -1;
                  b.vx = b.facing * 68;
                  b.vy = -130;
                  b.onGround = false;
                  b.pounceCooldown = 0.75 + Math.random() * 0.7;
                }
              }
            } else if (wb.mode === 'burrow_snow') {
              if (wb.burrower === 'bunny') {
                const toSnow = wb.snowX - b.x;
                if (wb.subPhase === 0) {
                  wb.bunnyPosture = 'normal';
                  if (Math.abs(toSnow) > 18 && b.onGround && b.pounceCooldown <= 0) {
                    b.facing = Math.sign(toSnow);
                    b.vx = b.facing * 135;
                    b.vy = -140;
                    b.onGround = false;
                    b.pounceCooldown = 0.28;
                  } else if (Math.abs(toSnow) <= 18 && b.onGround) {
                    b.vx = 0;
                    b.vy = -180;
                    b.onGround = false;
                    wb.subPhase = 1;
                    wb.subTimer = 0;
                  }
                } else if (wb.subPhase === 1) {
                  if (b.onGround) {
                    wb.bunnyPosture = 'burrowed';
                    b.vx = 0;
                    if (Math.random() < 0.09) spawnSnowBurst(b.x, bunnyGroundY + 4, 2, currentTheme.snowColor);
                    if (wb.subTimer > 3.2) {
                      wb.subPhase = 2;
                      wb.subTimer = 0;
                      wb.bunnyPosture = 'normal';
                      b.vy = -210;
                      b.vx = 85;
                      b.onGround = false;
                      spawnSnowBurst(b.x, bunnyGroundY + 8, 18, currentTheme.snowColor);
                      wb.bubbleBunny = 'Ку-ку!';
                      wb.bubbleBunnyTimer = 1.2;
                    }
                  }
                } else {
                  wb.bunnyPosture = 'normal';
                }
              } else {
                // Bunny hops up to the burrowed Wolf's wagging snow mound curiously
                wb.bunnyPosture = 'normal';
                const peekX = s.wolf.x + 42;
                const toPeek = peekX - b.x;
                if (Math.abs(toPeek) > 16 && b.onGround && b.pounceCooldown <= 0) {
                  b.facing = Math.sign(toPeek);
                  b.vx = b.facing * 105;
                  b.vy = -130;
                  b.onGround = false;
                  b.pounceCooldown = 0.35;
                } else {
                  b.facing = Math.sign(s.wolf.x - b.x) || -1;
                  if (wb.subPhase === 1 && !wb.bubbleBunnyTimer && wb.subTimer > 1.1) {
                    wb.bubbleBunny = 'Тук-тук!';
                    wb.bubbleBunnyTimer = 1.2;
                  }
                }
              }
            } else if (wb.mode === 'tree_scare') {
              const treeJumpX = fable.treeX + 24;
              if (wb.climber === 'bunny') {
                if (wb.subPhase === 0) {
                  const toBase = treeJumpX + 22 - b.x;
                  if (Math.abs(toBase) > 16 && b.y >= bunnyGroundY - 2 && b.onGround && b.pounceCooldown <= 0) {
                    wb.bunnyPosture = 'normal';
                    b.facing = Math.sign(toBase);
                    b.vx = b.facing * 135;
                    b.vy = -140;
                    b.onGround = false;
                    b.pounceCooldown = 0.28;
                  } else if (Math.abs(toBase) <= 16 || wb.bunnyPosture === 'tree_perch') {
                    wb.bunnyPosture = 'tree_perch';
                    b.facing = -1;
                    b.vx += (treeJumpX - b.x) * Math.min(1, dt * 6);
                    b.y += (taskbarTop - 84 - b.y) * Math.min(1, dt * 6);
                    b.onGround = false;
                    if (Math.abs(b.y - (taskbarTop - 84)) < 8) {
                      wb.subPhase = 1;
                      wb.subTimer = 0;
                      wb.guardCrowActive = true;
                      wb.guardCrowX = w + 32;
                      wb.guardCrowY = 36;
                      spawnSnowBurst(treeJumpX, taskbarTop - 84, 10, currentTheme.snowColor);
                    }
                  }
                } else if (wb.subPhase === 1) {
                  wb.bunnyPosture = 'tree_perch';
                  b.vx = 0;
                  b.y = taskbarTop - 84;
                  b.onGround = false;
                } else if (wb.subPhase === 2) {
                  wb.bunnyPosture = 'tree_perch';
                  b.vx = 0;
                  b.y = taskbarTop - 84;
                  b.onGround = false;
                  if (wb.subTimer > 0.65) {
                    wb.subPhase = 3;
                    wb.subTimer = 0;
                    wb.bunnyPosture = 'normal';
                    b.vx = -105;
                    b.vy = -120;
                    b.onGround = false;
                    wb.bubbleBunny = 'Ай!';
                    wb.bubbleBunnyTimer = 1.2;
                  }
                } else {
                  wb.bunnyPosture = 'normal';
                }
              } else {
                // Bunny hops near the base watching Wolf get chased down by the Crow
                wb.bunnyPosture = 'normal';
                const watchX = fable.treeX - 88;
                const d = watchX - b.x;
                if (Math.abs(d) > 16 && b.onGround && b.pounceCooldown <= 0) {
                  b.facing = Math.sign(d);
                  b.vx = b.facing * 95;
                  b.vy = -120;
                  b.onGround = false;
                  b.pounceCooldown = 0.45;
                } else {
                  b.facing = 1;
                }
              }
            } else if (wb.mode === 'bunny_tease') {
              if (wb.subPhase === 0) {
                wb.bunnyPosture = 'tease';
                b.facing = Math.sign(s.wolf.x - b.x) || -1;
                if (!wb.bubbleBunnyTimer && wb.subTimer > 0.4) {
                  wb.bubbleBunny = 'Догони!';
                  wb.bubbleBunnyTimer = 1.3;
                }
              } else if (wb.subPhase === 1) {
                wb.bunnyPosture = 'normal';
                if (b.onGround && b.pounceCooldown <= 0) {
                  const away = Math.sign(b.x - s.wolf.x) || 1;
                  b.facing = away;
                  b.vx = away * 135;
                  b.vy = -210;
                  b.onGround = false;
                  b.pounceCooldown = 0.9;
                }
              } else {
                wb.bunnyPosture = 'tease';
                b.facing = Math.sign(s.wolf.x - b.x) || -1;
              }
            } else if (wb.mode === 'snowball_toss') {
              wb.bunnyPosture = 'normal';
              const standX = Math.min(w - 165, Math.max(160, w * 0.34) + 185);
              const d = standX - b.x;
              if (Math.abs(d) > 15 && b.onGround && b.pounceCooldown <= 0) {
                b.facing = Math.sign(d);
                b.vx = b.facing * 120;
                b.vy = -135;
                b.onGround = false;
                b.pounceCooldown = 0.32;
              } else {
                b.facing = -1;
                if (
                  wb.toyBallActive &&
                  Math.abs(wb.toyBallX - b.x) < 28 &&
                  wb.toyBallVy > 0 &&
                  b.onGround
                ) {
                  b.vy = -135;
                  b.onGround = false;
                }
              }
            } else if (wb.mode === 'howl_chorus') {
              const spotX = Math.max(180, fable.treeX - 165) + 46;
              const d = spotX - b.x;
              if (Math.abs(d) > 16 && b.onGround && b.pounceCooldown <= 0) {
                wb.bunnyPosture = 'normal';
                b.facing = Math.sign(d);
                b.vx = b.facing * 115;
                b.vy = -130;
                b.onGround = false;
                b.pounceCooldown = 0.34;
              } else {
                b.facing = 1;
                wb.bunnyPosture = 'howl';
                if (!wb.bubbleBunnyTimer && wb.subTimer > 1.2) {
                  wb.bubbleBunny = 'Пи-и!';
                  wb.bubbleBunnyTimer = 1.4;
                }
              }
            } else if (wb.mode === 'leapfrog_slide') {
              const anchorX = Math.max(210, Math.min(w - 260, w * 0.44));
              if (wb.subPhase === 0) {
                wb.bunnyPosture = 'normal';
                const startX = anchorX - 115;
                if (Math.abs(b.x - startX) > 22 && wb.subTimer < 1.3 && b.onGround && b.pounceCooldown <= 0) {
                  b.facing = Math.sign(startX - b.x);
                  b.vx = b.facing * 125;
                  b.vy = -130;
                  b.onGround = false;
                  b.pounceCooldown = 0.3;
                } else if (b.onGround && wb.subTimer >= 1.1) {
                  // High vaulting leapfrog jump right over Wolf's head!
                  b.facing = 1;
                  b.vx = 205;
                  b.vy = -255;
                  b.onGround = false;
                  wb.subPhase = 1;
                  wb.subTimer = 0;
                  festiveAudio.playCritterChirrup('bunny');
                }
              } else if (wb.subPhase === 1) {
                if (!b.onGround) {
                  wb.bunnyPosture = 'normal';
                } else {
                  wb.bunnyPosture = 'slide';
                  b.vx = 185 * Math.max(0, 1 - wb.subTimer * 0.55);
                  if (Math.abs(b.vx) > 25 && Math.random() < 0.45) {
                    spawnSnowBurst(b.x - 10, bunnyGroundY + 10, 2, '#bae6fd', -b.vx * 0.3, -10);
                  }
                  if (!wb.bubbleBunnyTimer && wb.subTimer < 0.8) {
                    wb.bubbleBunny = 'Уи-и-и!';
                    wb.bubbleBunnyTimer = 1.2;
                  }
                  if (Math.abs(b.vx) <= 22) {
                    wb.subPhase = 2;
                    wb.subTimer = 0;
                    wb.bunnyPosture = 'normal';
                    b.vx = 0;
                  }
                }
              } else {
                wb.bunnyPosture = 'normal';
              }
            }
          } else if (b.onGround && b.pounceCooldown <= 0 && Math.random() < 0.025) {
            wb.bunnyPosture = 'normal';
            b.facing = b.x < 140 ? 1 : b.x > w - 140 ? -1 : Math.random() < 0.5 ? 1 : -1;
            b.vx = b.facing * 52;
            b.vy = -125;
            b.onGround = false;
            b.pounceCooldown = 1.2 + Math.random() * 1.4;
          }

          if (wb.bunnyPosture === 'tree_perch') {
            // Perched on spruce branch until Crow chases down
          } else if (!b.onGround) {
            b.x += b.vx * dt;
            b.vy += 600 * dt;
            b.y += b.vy * dt;
            if (b.y >= bunnyGroundY + 3) {
              b.y = bunnyGroundY + 3;
              b.vx = 0;
              b.vy = 0;
              b.onGround = true;
            }
          } else {
            if (wb.bunnyPosture === 'slide') {
              b.x += b.vx * dt;
            }
            b.y += (bunnyGroundY + 3 - b.y) * Math.min(1, dt * 12);
          }
          b.x = Math.max(85, Math.min(w - 95, b.x));
          b.phase += dt * 3;
          drawBunny(b, currentTheme.scarfPrimary, bunnyGroundY, wb.bunnyPosture, currentTheme.snowColor);
          if (wb.bubbleBunnyTimer > 0 && wb.bubbleBunny) {
            drawSpeechBubble(b.x, b.y - 26, wb.bubbleBunny, wb.bubbleBunnyTimer);
          }
        }

        // Draw Guard Crow & Toy Snowball for Wolf/Bunny scenes
        if (wb.guardCrowActive) {
          drawCrowSprite(
            wb.guardCrowX,
            wb.guardCrowY,
            wb.guardCrowFacing,
            wb.guardWingPhase,
            true,
            wb.mode === 'tree_scare' && wb.subPhase === 2,
            false
          );
          if (wb.guardBubbleTimer > 0 && wb.guardBubble) {
            drawSpeechBubble(wb.guardCrowX - 18, wb.guardCrowY - 22, wb.guardBubble, wb.guardBubbleTimer);
          }
        }
        if (wb.mode === 'snowball_toss' && wb.toyBallActive) {
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(wb.toyBallX, wb.toyBallY, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#bae6fd';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
        }

        if (st.activeCritters.owl) {
          const owl = s.owl;
          const perchOwlX = st.showDesktopWindow
            ? Math.min(w - 80, windowPosRef.current.x + 280)
            : w * 0.45;
          const perchOwlY = st.showDesktopWindow ? Math.max(28, windowPosRef.current.y - 12) : 64;

          const targetX =
            cursorActive
              ? s.cursor.x + Math.sin(frameAcc * 1.9) * 58
              : perchOwlX;
          const targetY =
            cursorActive
              ? Math.max(26, Math.min(groundY - 48, s.cursor.y - 44 + Math.cos(frameAcc * 2.3) * 24))
              : perchOwlY;

          const ax = (targetX - owl.x) * (1.8 + play * 1.5);
          const ay = (targetY - owl.y) * (1.8 + play * 1.5);
          owl.vx = (owl.vx + ax * dt) * 0.92;
          owl.vy = (owl.vy + ay * dt) * 0.92;
          owl.x += owl.vx * dt;
          owl.y += owl.vy * dt;
          owl.phase += dt * 2.5;
          drawOwl(owl, currentTheme.scarfPrimary);
        }
      }

      // Draw spruce tree AFTER ground animals so animals walk BEHIND it
      if (showSpruce) {
        drawFairyTree(fable.treeX, taskbarTop, currentTheme.snowColor, frameAcc, branchSnowFactor);
      }

      // Draw Crow perched ON the tree branch, falling cheese wedge, and fable speech cue
      if (st.crittersEnabled && st.activeCritters.fox) {
        drawCrow(fable);
        if (fable.phase === 'CHEESE_FALLING') {
          drawCheese(fable.cheeseX, fable.cheeseY, fable.cheeseRot, 1.05);
        }
        if (fable.bubbleTimer > 0 && fable.bubbleText) {
          const bx =
            fable.bubbleTarget === 'crow'
              ? fable.crowX - 24
              : s.fox.x + s.fox.facing * 18;
          const by =
            fable.bubbleTarget === 'crow' ? fable.crowY - 22 : s.fox.y - 28;
          drawSpeechBubble(bx, by, fable.bubbleText, fable.bubbleTimer);
        }
      }

      // Render ALL snowmen AFTER the tree so ONLY the snowman is in front of the spruce tree
      if (st.snowmenEnabled) {
        visibleSnowmen.forEach((sm) => {
          drawSnowman(
            sm,
            sm.x,
            groundY,
            currentTheme.scarfPrimary,
            currentTheme.scarfSecondary
          );
          if (sm.bubbleTimer > 0 && sm.bubbleText) {
            drawSpeechBubble(sm.x, groundY - 82, sm.bubbleText, sm.bubbleTimer);
          }
        });
      }

      // 6. Flying 3D Snowballs -> Frost Splats
      if (st.snowballsEnabled) {
        for (let i = s.snowballs.length - 1; i >= 0; i--) {
          const sb = s.snowballs[i];
          sb.progress += dt * sb.speed;
          const t = Math.min(1, sb.progress);
          const arcY = -Math.sin(t * Math.PI) * 95;
          const x = sb.startX + (sb.targetX - sb.startX) * t;
          const y = sb.startY + (sb.targetY - sb.startY) * t + arcY;
          const radius = 6 + t * 26;

          ctx.save();
          ctx.fillStyle = 'rgba(0,0,0,0.18)';
          ctx.beginPath();
          ctx.arc(x + 4, y + 6, radius, 0, Math.PI * 2);
          ctx.fill();

          const ballGrad = ctx.createRadialGradient(
            x - radius * 0.3,
            y - radius * 0.3,
            radius * 0.15,
            x,
            y,
            radius
          );
          ballGrad.addColorStop(0, '#ffffff');
          ballGrad.addColorStop(1, '#dbeafe');
          ctx.fillStyle = ballGrad;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          if (sb.progress >= 1) {
            s.snowballs.splice(i, 1);
            festiveAudio.playSnowballSplat();
            spawnSnowBurst(sb.targetX, sb.targetY, 14, '#f0f9ff');
            const rays = Array.from({ length: 11 }, (_, idx) => ({
              angle: (idx / 11) * Math.PI * 2 + (Math.random() - 0.5) * 0.35,
              len: 24 + Math.random() * 28,
              width: 6 + Math.random() * 8,
            }));
            s.splats.push({
              x: sb.targetX,
              y: sb.targetY,
              radius: 34,
              life: 6.5,
              maxLife: 6.5,
              rays,
            });
          }
        }
      }

      // 8. Frost Splats melting on screen
      for (let i = s.splats.length - 1; i >= 0; i--) {
        const sp = s.splats[i];
        sp.life -= dt;
        if (sp.life <= 0) {
          s.splats.splice(i, 1);
          continue;
        }
        drawFrostSplat(sp);
      }

      // 9. Burst particles (also softly settle back onto taskbar!)
      for (let i = s.bursts.length - 1; i >= 0; i--) {
        const p = s.bursts[i];
        p.life -= dt;
        if (p.life <= 0) {
          s.bursts.splice(i, 1);
          continue;
        }
        p.vy += 260 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        if (st.snowCapsOnIcons && p.y >= taskbarTop - 2 && p.vy > 0) {
          const tb = s.surfaces.get('taskbar');
          if (tb) {
            depositSnowOntoSurface(tb, p.x, 0.25, liveWind);
          }
          s.bursts.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.x + p.y) * 0.06);
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        const d = p.r * 1.35;
        ctx.beginPath();
        ctx.moveTo(0, -d);
        ctx.lineTo(d * 0.42, -d * 0.42);
        ctx.lineTo(d, 0);
        ctx.lineTo(d * 0.42, d * 0.42);
        ctx.lineTo(0, d);
        ctx.lineTo(-d * 0.42, d * 0.42);
        ctx.lineTo(-d, 0);
        ctx.lineTo(-d * 0.42, -d * 0.42);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [onStatsUpdate, settings.monitorLayout, settings.showDesktopWindow]);

  const isPointOnTree = (x: number, y: number, rectW: number, rectH: number) => {
    const taskbarTop = overlayMode ? rectH : rectH - 40;
    const tx = simRef.current.fable.treeX;
    return Math.abs(x - tx) <= 72 && y >= taskbarTop - 208 && y <= taskbarTop && rectW > 0;
  };

  const setElectronIgnoreMouse = (ignore: boolean) => {
    if (!overlayMode || !window.electronOverlay) return;
    if (lastIgnoreMouseRef.current !== ignore) {
      lastIgnoreMouseRef.current = ignore;
      window.electronOverlay.setIgnoreMouse(ignore);
    }
  };

  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (isPointOnTree(x, y, rect.width, rect.height)) {
      e.preventDefault();
      e.stopPropagation();
      treeDragRef.current = {
        active: true,
        offsetX: x - simRef.current.fable.treeX,
      };
      setElectronIgnoreMouse(false);
    }
  };

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const c = simRef.current.cursor;
    if (c.inside) {
      c.vx = x - c.x;
      c.vy = y - c.y;
    } else {
      c.vx = 0;
      c.vy = 0;
    }
    c.x = x;
    c.y = y;
    c.inside = true;
    c.idleTime = 0;

    if (treeDragRef.current.active) {
      const minX = overlayMode ? 95 : 245;
      const maxX = Math.max(minX, rect.width - 95);
      const nextX = Math.max(minX, Math.min(maxX, x - treeDragRef.current.offsetX));
      simRef.current.fable.treeX = nextX;
      const ratio = Math.max(0.05, Math.min(0.95, nextX / Math.max(1, rect.width)));
      treeRatioRef.current = ratio;
      try {
        localStorage.setItem('newyear_tree_x_ratio', String(ratio));
      } catch {
        // ignore
      }
      setElectronIgnoreMouse(false);
      return;
    }

    if (overlayMode) {
      const overTree = isPointOnTree(x, y, rect.width, rect.height);
      setElectronIgnoreMouse(!overTree);
      if (stageRef.current) {
        stageRef.current.style.cursor = overTree ? 'grab' : 'default';
      }
    }

    if (dragRef.current.active) {
      setWindowPos({
        x: Math.max(110, Math.min(rect.width - 340, x - dragRef.current.offsetX)),
        y: Math.max(16, Math.min(rect.height - 230, y - dragRef.current.offsetY)),
      });
    }
  };

  const handleStageMouseUp = () => {
    dragRef.current.active = false;
    if (treeDragRef.current.active) {
      treeDragRef.current.active = false;
      setElectronIgnoreMouse(true);
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    festiveAudio.unlock();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const s = simRef.current;

    for (let i = s.splats.length - 1; i >= 0; i--) {
      const sp = s.splats[i];
      if (Math.hypot(x - sp.x, y - sp.y) < sp.radius * 1.2) {
        s.splats.splice(i, 1);
        spawnSnowBurst(sp.x, sp.y, 10, '#e0f2fe');
        festiveAudio.playChime(5);
        return;
      }
    }

    if (settings.enabled && settings.crittersEnabled) {
      if (settings.activeCritters.fox && Math.hypot(x - s.fox.x, y - s.fox.y) < 30) {
        s.fox.vy = -195;
        s.fox.onGround = false;
        s.fox.curled = false;
        s.fox.excited = 1.4;
        festiveAudio.playCritterChirrup('fox');
        spawnSnowBurst(s.fox.x, s.fox.y - 8, 8, '#fde68a');
        return;
      }
      if (settings.activeCritters.wolf && Math.hypot(x - s.wolf.x, y - s.wolf.y) < 34) {
        s.wolf.vy = -215;
        s.wolf.onGround = false;
        s.wolf.excited = 1.5;
        festiveAudio.playCritterChirrup('wolf');
        spawnSnowBurst(s.wolf.x, s.wolf.y - 8, 9, '#e2e8f0');
        return;
      }
      if (settings.activeCritters.bunny && Math.hypot(x - s.bunny.x, y - s.bunny.y) < 28) {
        s.bunny.vy = -175;
        s.bunny.onGround = false;
        festiveAudio.playCritterChirrup('bunny');
        spawnSnowBurst(s.bunny.x, s.bunny.y - 8, 8, '#fbcfe8');
        return;
      }
      if (settings.activeCritters.owl && Math.hypot(x - s.owl.x, y - s.owl.y) < 28) {
        s.owl.vy -= 120;
        festiveAudio.playCritterChirrup('owl');
        spawnSnowBurst(s.owl.x, s.owl.y, 8, '#bae6fd');
        return;
      }
      if (
        settings.activeCritters.fox &&
        Math.abs(x - s.fable.treeX) < 48 &&
        y < s.height - 40 &&
        y > s.height - 205
      ) {
        if (s.fable.phase === 'IDLE') {
          s.fable.cooldown = 0.05;
        } else if (s.fable.phase === 'FOX_SITTING') {
          s.fable.phase = 'CROW_CAWING';
          s.fable.timer = 0;
          s.fable.cawPlayed = false;
        }
        return;
      }
    }

    if (settings.enabled && settings.snowmenEnabled) {
      const groundY = s.height - 53;
      const visibleSnowmen =
        settings.monitorLayout === 'single' ? [s.snowmen[1]] : s.snowmen;
      for (const sm of visibleSnowmen) {
        const sx = sm.x || (sm.side === 'left' ? 46 : s.width - 46);
        if (Math.hypot(x - sx, y - (groundY - 28)) < 42) {
          if (settings.snowballsEnabled && !sm.shoveling) {
            sm.throwing = true;
            sm.windup = 0.01;
          }
          return;
        }
      }
    }

    if (trayOpen) setTrayOpen(false);
    setSelectedIcon(null);
  };

  const formattedTime = useMemo(() => {
    const hh = String(nowClock.getHours()).padStart(2, '0');
    const mm = String(nowClock.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }, [nowClock]);

  const formattedDate = useMemo(() => {
    const dd = String(nowClock.getDate()).padStart(2, '0');
    const mo = String(nowClock.getMonth() + 1).padStart(2, '0');
    const yy = nowClock.getFullYear();
    return `${dd}.${mo}.${yy}`;
  }, [nowClock]);

  const activeBackdrop = settings.customWallpaperUrl ?? theme.wallpaperUrl;

  if (overlayMode) {
    return (
      <div
        ref={stageRef}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseLeave={() => {
          simRef.current.cursor.inside = false;
          treeDragRef.current.active = false;
          setElectronIgnoreMouse(true);
        }}
        onMouseUp={handleStageMouseUp}
        onClick={handleStageClick}
        className="fixed inset-0 h-screen w-screen overflow-hidden bg-transparent select-none"
      >
        <canvas
          ref={canvasRef}
          className="pointer-events-none fixed inset-0 h-screen w-screen"
        />
      </div>
    );
  }

  return (
    <div className="relative w-full">
      <div
        ref={stageRef}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseLeave={() => {
          simRef.current.cursor.inside = false;
          dragRef.current.active = false;
          treeDragRef.current.active = false;
        }}
        onMouseUp={handleStageMouseUp}
        onClick={handleStageClick}
        className="relative w-full h-[520px] xl:h-[580px] overflow-hidden rounded-xl border border-slate-700/80 bg-[#070d18] shadow-2xl select-none"
      >
        {/* Multi-monitor backdrop grid (real Win10 desktop or custom uploaded screenshot) */}
        <div
          className="absolute inset-0 grid"
          style={{
            gridTemplateColumns: `repeat(${monitorCount}, minmax(0, 1fr))`,
          }}
        >
          {Array.from({ length: monitorCount }).map((_, idx) => (
            <div
              key={idx}
              className={`relative h-full w-full overflow-hidden ${
                idx > 0 ? 'border-l-[6px] border-[#05080f]' : ''
              }`}
              style={{ background: theme.fallbackGradient }}
            >
              {!wallpaperError && (
                <img
                  src={activeBackdrop}
                  alt={settings.customWallpaperUrl ? 'Ваш рабочий стол Windows 10' : theme.name}
                  referrerPolicy="no-referrer"
                  onError={() => setWallpaperError(true)}
                  className="h-full w-full object-cover"
                  draggable={false}
                />
              )}

              {monitorCount > 1 && (
                <div className="pointer-events-none absolute top-2.5 right-3 rounded bg-black/45 px-2 py-0.5 text-[11px] font-mono-code text-slate-200 backdrop-blur-sm">
                  {idx === 0
                    ? 'Дисплей 1 · Основной'
                    : `Дисплей ${idx + 1} · Расширенный`}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Desktop Shortcut Icons (Real Canvas snowdrifts accumulate & brush off their top edges!) */}
        <div className="absolute top-4 left-4 z-10 flex flex-col gap-2.5">
          {DESKTOP_ICONS.map((item, idx) => {
            const IconComp = item.icon;
            const isSel = selectedIcon === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  iconRefs.current[idx] = el;
                }}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  festiveAudio.unlock();
                  setSelectedIcon(item.id);
                  const surf = simRef.current.surfaces.get(`icon-${item.id}`);
                  if (surf) {
                    for (let b = 0; b < surf.bins.length; b++) {
                      surf.bins[b] *= 0.25;
                    }
                    spawnSnowBurst(surf.x + surf.width * 0.5, surf.y, 8);
                  }
                  if (item.id === 'rust') {
                    onUpdate({ showDesktopWindow: true });
                  }
                }}
                className={`group relative flex w-[78px] flex-col items-center gap-1 rounded px-1.5 py-2 text-center transition-colors cursor-pointer ${
                  isSel
                    ? 'bg-sky-400/25 ring-1 ring-sky-300/60'
                    : 'hover:bg-white/10'
                }`}
              >
                <IconComp className={`h-7 w-7 drop-shadow-md ${item.accent}`} />
                <span
                  className={`text-[11px] leading-tight line-clamp-2 ${
                    theme.isLightBackdrop && !settings.customWallpaperUrl
                      ? 'text-slate-900 font-medium drop-shadow-[0_1px_1px_rgba(255,255,255,0.85)]'
                      : 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Movable Windows 10 Window (Uneven wind-blown snowdrift settles directly on its top frame!) */}
        {settings.showDesktopWindow && (
          <div
            style={{
              transform: `translate3d(${windowPos.x}px, ${windowPos.y}px, 0)`,
            }}
            onClick={(e) => e.stopPropagation()}
            className="absolute top-0 left-0 z-10 w-[320px] rounded-md border border-slate-700/80 bg-[#0f172a]/92 shadow-2xl backdrop-blur-md"
          >
            <div
              onMouseDown={(e) => {
                e.stopPropagation();
                const rect = stageRef.current?.getBoundingClientRect();
                if (!rect) return;
                dragRef.current = {
                  active: true,
                  offsetX: e.clientX - rect.left - windowPos.x,
                  offsetY: e.clientY - rect.top - windowPos.y,
                };
              }}
              className="flex items-center justify-between border-b border-white/10 bg-[#162033] px-3 py-1.5 cursor-grab active:cursor-grabbing rounded-t-md"
            >
              <span className="truncate text-[11px] font-medium text-slate-200">
                Новогоднее письмо.txt — Блокнот
              </span>
              <button
                type="button"
                aria-label="Закрыть окно"
                onClick={() => onUpdate({ showDesktopWindow: false })}
                className="rounded p-0.5 text-slate-400 hover:bg-rose-500/80 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="p-3.5 text-xs leading-relaxed text-slate-200 space-y-2">
              <p className="text-amber-200 font-medium">
                Оверлей поверх существующего экрана Windows 10
              </p>
              <p className="text-slate-300">
                Снег оседает на верхнем краю окна, иконках и панели задач неравномерно
                из-за ветра. Проведите мышкой по сугробу, чтобы смахнуть его!
              </p>
              <p className="text-slate-400 text-[11px]">
                Настройка снежков и всех эффектов — через иконку снежинки в статусбаре.
              </p>
            </div>
          </div>
        )}

        {/* Transparent Canvas2D Overlay */}
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 z-20 h-full w-full"
        />

        {/* Windows 10 Taskbar & Status Bar */}
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: theme.taskbarBg,
            borderColor: theme.taskbarBorder,
          }}
          className="absolute bottom-0 left-0 right-0 z-30 flex h-10 items-center justify-between border-t px-2 backdrop-blur-md"
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTrayOpen((v) => !v)}
              title="Пуск · Открыть управление сказкой"
              className="flex h-9 w-10 items-center justify-center rounded-sm text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4 fill-current"
                aria-hidden="true"
              >
                <path d="M1 2.5l6.2-.9v6.1H1V2.5zm7.2-1L15 0.5v7.2H8.2V1.5zM1 8.6h6.2v6.1L1 13.8V8.6zm7.2 0H15v7.1l-6.8-1V8.6z" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => onUpdate({ showDesktopWindow: !settings.showDesktopWindow })}
              className={`flex h-9 items-center gap-2 rounded-sm px-2.5 text-xs transition-colors cursor-pointer ${
                settings.showDesktopWindow
                  ? 'bg-white/12 border-b-2 border-amber-300 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline whitespace-nowrap">
                Новогоднее письмо
              </span>
            </button>
          </div>

          <div className="flex items-center gap-0.5 text-xs text-slate-200">
            <button
              type="button"
              onClick={() => setTrayOpen((v) => !v)}
              aria-label="Скрытые значки"
              className="flex h-8 w-6 items-center justify-center rounded-sm text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                festiveAudio.unlock();
                setTrayOpen((v) => !v);
              }}
              aria-expanded={trayOpen}
              title="Новогодняя сказка — Управление из статусбара"
              className={`relative flex h-8 items-center gap-1.5 rounded-sm px-2 transition-colors cursor-pointer ${
                trayOpen
                  ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-300/40'
                  : 'hover:bg-white/10 text-amber-200'
              }`}
            >
              <Snowflake className="h-4 w-4 shrink-0" />
              <span className="hidden md:inline text-[11px] font-medium whitespace-nowrap">
                Сказка
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                festiveAudio.unlock();
                onUpdate({ soundEnabled: !settings.soundEnabled });
              }}
              title={settings.soundEnabled ? 'Выключить звук' : 'Включить звук'}
              className="flex h-8 w-7 items-center justify-center rounded-sm text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              {settings.soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-slate-500" />
              )}
            </button>

            <span className="hidden sm:inline px-1.5 text-[11px] text-slate-300">
              РУС
            </span>

            <div className="flex flex-col items-end justify-center px-2 leading-tight font-mono-code text-[10px] text-slate-200 tabular-nums">
              <span>{formattedTime}</span>
              <span className="text-slate-400">{formattedDate}</span>
            </div>

            <div className="ml-1 h-full w-1.5 border-l border-white/15" />
          </div>
        </div>

        <TrayFlyout
          open={trayOpen}
          onClose={() => setTrayOpen(false)}
          settings={settings}
          onUpdate={onUpdate}
          onClearDrifts={() => {
            festiveAudio.unlock();
            festiveAudio.playChime(3);
            onClearDrifts();
          }}
          onTriggerSnowball={() => {
            if (!settings.snowmenEnabled || !settings.snowballsEnabled) return;
            festiveAudio.unlock();
            const s = simRef.current;
            const visible =
              settings.monitorLayout === 'single' ? [s.snowmen[1]] : s.snowmen;
            const chosen = visible[Math.floor(Math.random() * visible.length)];
            chosen.throwing = true;
            chosen.windup = 0.01;
          }}
          onTriggerFestiveBurst={() => {
            festiveAudio.unlock();
            festiveAudio.playSleighBells();
            const s = simRef.current;
            const palette = GARLAND_PALETTES[settings.garlandMode].bulbs;
            for (let i = 0; i < 36; i++) {
              const angle = (Math.PI * 2 * i) / 36;
              const spd = 75 + Math.random() * 190;
              s.bursts.push({
                x: s.width * 0.5,
                y: s.height * 0.42,
                vx: Math.cos(angle) * spd,
                vy: Math.sin(angle) * spd - 35,
                life: 1.2,
                maxLife: 1.4,
                r: 2.5 + Math.random() * 2,
                color: palette[i % palette.length],
              });
            }
          }}
        />
      </div>
    </div>
  );
};
