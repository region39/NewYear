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

interface Win10DesktopStageProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  snowballSignal: number;
  burstSignal: number;
  onStatsUpdate: (stats: SimulationStats) => void;
  trayOpen: boolean;
  setTrayOpen: React.Dispatch<React.SetStateAction<boolean>>;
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
  windup: number;
  throwing: boolean;
  bobPhase: number;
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
  for (let i = 0; i < binCount; i++) {
    const t = binCount > 1 ? i / (binCount - 1) : 0.5;
    // Smooth edge taper + uneven wind-sculpted wave
    const edgeTaper = Math.sin(t * Math.PI);
    const windSlope = 0.72 + wBias * (t - 0.5) * 0.65;
    const ripple =
      0.75 +
      0.22 * Math.sin(t * 7.5 + seedOffset) +
      0.13 * Math.cos(t * 14.0 + seedOffset * 1.7);
    bins[i] = Math.max(0, Math.min(maxHeight, maxHeight * 0.42 * edgeTaper * windSlope * ripple));
  }
  return bins;
}

export const Win10DesktopStage: React.FC<Win10DesktopStageProps> = ({
  settings,
  onUpdate,
  snowballSignal,
  burstSignal,
  onStatsUpdate,
  trayOpen,
  setTrayOpen,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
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
      { side: 'left', windup: 0, throwing: false, bobPhase: 0 },
      { side: 'right', windup: 0, throwing: false, bobPhase: 1.8 },
    ] as SnowmanState[],
    fable: {
      phase: 'IDLE',
      timer: 0,
      cooldown: 4.5,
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
    const taskbarTop = h - 40;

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

    ensureSurface('taskbar', 0, taskbarTop, w, 15, 6, 0.7);

    if (st.showDesktopWindow) {
      ensureSurface(
        'window',
        windowPosRef.current.x + 2,
        windowPosRef.current.y,
        316,
        13,
        5,
        2.1
      );
    } else {
      s.surfaces.delete('window');
    }

    const stageRect = stageRef.current?.getBoundingClientRect();
    if (stageRect) {
      DESKTOP_ICONS.forEach((icon, idx) => {
        const el = iconRefs.current[idx];
        if (!el) return;
        const r = el.getBoundingClientRect();
        ensureSurface(
          `icon-${icon.id}`,
          r.left - stageRect.left + 8,
          r.top - stageRect.top + 3,
          r.width - 16,
          10,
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
      const startX = sm.side === 'left' ? 58 : w - 58;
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
      // Wind pushes snow unevenly across surface (windward/leeward drift profile)
      const normX = surf.bins.length > 1 ? bin / (surf.bins.length - 1) : 0.5;
      const windBias = Math.max(0.25, 1.0 + wind * (normX - 0.5) * 1.35);
      const edgeTaper = Math.sin(normX * Math.PI) * 0.85 + 0.15;
      const cap = surf.maxHeight * Math.min(1.25, windBias) * edgeTaper;

      if (surf.bins[bin] < cap) {
        surf.bins[bin] = Math.min(cap, surf.bins[bin] + amount);
        // Gentle spread to neighboring bin
        const neighbor = wind >= 0 ? Math.min(surf.bins.length - 1, bin + 1) : Math.max(0, bin - 1);
        surf.bins[neighbor] = Math.min(cap, surf.bins[neighbor] + amount * 0.45);
      }
      return true;
    };

    const relaxSnowDrifts = (surf: SnowSurface, wind: number, dt: number) => {
      const bins = surf.bins;
      const maxSlope = 1.45;
      // Angle-of-repose smoothing + subtle wind creep
      for (let i = 0; i < bins.length - 1; i++) {
        const diff = bins[i] - bins[i + 1];
        if (Math.abs(diff) > maxSlope) {
          const transfer = (Math.abs(diff) - maxSlope) * 0.35;
          if (diff > 0) {
            bins[i] -= transfer;
            bins[i + 1] += transfer;
          } else {
            bins[i] += transfer;
            bins[i + 1] -= transfer;
          }
        }
      }
      // Subtle wind erosion & drift creep
      if (Math.abs(wind) > 0.2 && Math.random() < 0.35) {
        const dir = wind > 0 ? 1 : -1;
        const idx = Math.floor(Math.random() * (bins.length - 2)) + 1;
        const next = idx + dir;
        if (next >= 0 && next < bins.length && bins[idx] > 2.0) {
          const creep = Math.min(bins[idx] * 0.08, Math.abs(wind) * dt * 2.2);
          bins[idx] -= creep;
          bins[next] = Math.min(surf.maxHeight * 1.15, bins[next] + creep);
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
      if (speed < 1.2) return;
      const brushRadius = 24;
      let totalSwept = 0;

      simRef.current.surfaces.forEach((surf) => {
        if (cx < surf.x - brushRadius || cx > surf.x + surf.width + brushRadius) return;
        if (cy < surf.y - surf.maxHeight - 16 || cy > surf.y + 18) return;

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
          const dist = Math.hypot(bx - cx, surf.y - surf.bins[b] * 0.5 - cy);
          if (dist < brushRadius && surf.bins[b] > 0.25) {
            const falloff = 1 - dist / brushRadius;
            const carve = Math.min(
              surf.bins[b],
              surf.bins[b] * (0.45 + Math.min(0.5, speed * 0.02)) * falloff
            );
            surf.bins[b] -= carve;
            totalSwept += carve;
          }
        }
      });

      if (totalSwept > 0.6) {
        const count = Math.min(14, Math.max(2, Math.round(totalSwept * 0.9)));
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

    const drawSnowSurfaceDrift = (surf: SnowSurface, snowColor: string) => {
      const bins = surf.bins;
      if (bins.length < 2) return;

      // Check if there's any visible snow on this element
      let maxVal = 0;
      for (let i = 0; i < bins.length; i++) {
        if (bins[i] > maxVal) maxVal = bins[i];
      }
      if (maxVal < 0.35) return;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(surf.x, surf.y + 1.5);

      const firstY = surf.y - bins[0];
      ctx.lineTo(surf.x, firstY);

      for (let i = 0; i < bins.length - 1; i++) {
        const x0 = surf.x + (i + 0.5) * surf.binSize;
        const y0 = surf.y - bins[i];
        const x1 = surf.x + (i + 1.5) * surf.binSize;
        const y1 = surf.y - bins[i + 1];
        const mx = (x0 + x1) * 0.5;
        const my = (y0 + y1) * 0.5;
        ctx.quadraticCurveTo(x0, y0, mx, my);
      }

      const lastX = surf.x + surf.width;
      const lastY = surf.y - bins[bins.length - 1];
      ctx.lineTo(lastX, lastY);
      ctx.lineTo(lastX, surf.y + 1.5);
      ctx.closePath();

      // Creamy snow gradient (bright crust top, cool shadow base)
      const grad = ctx.createLinearGradient(0, surf.y - maxVal, 0, surf.y + 2);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, snowColor);
      grad.addColorStop(1, 'rgba(186, 220, 248, 0.88)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle crisp rim highlight
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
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
      ctx.font = '600 11px Manrope, sans-serif';
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.beginPath();
      ctx.roundRect(x - tw * 0.5 - 7, y - 10, tw + 14, 18, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y - 0.5);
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
        // Wolf burrowed head-first in deep snow with bushy silver tail sticking out & wagging!
        drawSnowMound(c.x, groundY + 13, snowColor, 24, 13);
        ctx.save();
        ctx.translate(c.x, groundY + 4);
        ctx.scale(c.facing, 1);
        const wag = Math.sin(c.phase * 7.5) * 0.38;
        ctx.save();
        ctx.translate(-3, -2);
        ctx.rotate(-1.15 + wag);
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.ellipse(-8, 0, 12, 5.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.ellipse(-16, 0, 5, 3.6, 0, 0, Math.PI * 2);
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
          ? Math.sin(c.phase * 2) * (Math.abs(c.vx) > 8 ? 2.4 : 0.7)
          : 0;
      ctx.translate(0, bob);

      if (c.onGround && posture !== 'tree_perch') {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(0, 15, 20, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (posture !== 'tree_perch') {
        const shadowScale = Math.max(0.35, 1 - (groundY - c.y) / 160);
        ctx.fillStyle = `rgba(0,0,0,${0.22 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(0, groundY - c.y + 15, 18 * shadowScale, 3.5 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (posture === 'faceplant') {
        // Playful snout-in-snow tumble posture
        ctx.save();
        ctx.rotate(0.42);
        ctx.fillStyle = '#64748b';
        ctx.save();
        ctx.translate(-14, -4);
        ctx.rotate(-0.9 + Math.sin(c.phase * 6) * 0.25);
        ctx.beginPath();
        ctx.ellipse(-9, 0, 11, 4.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = '#7c8ba1';
        ctx.beginPath();
        ctx.ellipse(0, 2, 16, 8.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = scarf2;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(8, -4);
        ctx.lineTo(12, 6);
        ctx.stroke();
        ctx.fillStyle = '#7c8ba1';
        ctx.beginPath();
        ctx.arc(14, -1, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawSnowMound(14, 12, snowColor, 12, 6);
        ctx.restore();
        return;
      }

      if (posture === 'howl') {
        // Seated howling wolf gazing up at the red star
        const tailWag = Math.sin(c.phase * 3) * 0.16;
        ctx.save();
        ctx.translate(-11, 10);
        ctx.rotate(0.25 + tailWag);
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.ellipse(-10, 0, 12, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.ellipse(-17, 0, 4.8, 3.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.ellipse(-4, 7, 11, 8, -0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7c8ba1';
        ctx.beginPath();
        ctx.ellipse(2, 0, 9, 11.5, 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.ellipse(7, 0, 4.5, 8, 0.12, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(5, 6);
        ctx.lineTo(6, 15);
        ctx.moveTo(10, 6);
        ctx.lineTo(11, 15);
        ctx.stroke();

        ctx.strokeStyle = scarf2;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(9, -3);
        ctx.stroke();

        // Head tilted high up howling
        ctx.save();
        ctx.translate(6, -13);
        ctx.rotate(-0.72);
        ctx.fillStyle = '#7c8ba1';
        ctx.beginPath();
        ctx.arc(0, 0, 8.4, 0, Math.PI * 2);
        ctx.fill();
        // Open howling upper/lower muzzle
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.moveTo(3, -3.5);
        ctx.lineTo(15, -2.5);
        ctx.lineTo(4, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(3, 1.8);
        ctx.lineTo(13, 3.2);
        ctx.lineTo(3, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(14.5, -2.2, 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.moveTo(-4, -6);
        ctx.lineTo(-1, -15);
        ctx.lineTo(3, -6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(3.5, -2, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.restore();
        return;
      }

      // Bushy silver-tipped wolf tail
      const tailWag = Math.sin(c.phase * 3.2) * 0.24;
      ctx.save();
      ctx.translate(-15, 1);
      ctx.rotate(-0.28 + tailWag);
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.ellipse(-10, 0, 12.5, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.ellipse(-17, 0, 5, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Stride legs
      const stride = Math.abs(c.vx) > 6 ? Math.sin(c.phase * 2.4) * 6 : 0;
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, 7);
      ctx.lineTo(-11 - stride * 0.6, 15);
      ctx.moveTo(-4, 7);
      ctx.lineTo(-3 + stride * 0.6, 15);
      ctx.moveTo(7, 7);
      ctx.lineTo(6 - stride * 0.6, 15);
      ctx.moveTo(12, 7);
      ctx.lineTo(13 + stride * 0.6, 15);
      ctx.stroke();

      // Sleek silver-grey wolf torso
      ctx.fillStyle = '#7c8ba1';
      ctx.beginPath();
      ctx.ellipse(0, 2, 16.5, 8.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Darker dorsal fur ridge
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.ellipse(-2, -3.5, 12, 3.8, -0.05, 0, Math.PI * 2);
      ctx.fill();

      // Pale winter chest ruff
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(10, 3.5, 6.2, 6.8, 0.2, 0, Math.PI * 2);
      ctx.fill();

      // Warm scarf
      ctx.strokeStyle = scarf2;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(7, -4);
      ctx.lineTo(12, 6);
      ctx.stroke();
      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(-1, 6 + Math.sin(c.phase * 2) * 1.6);
      ctx.stroke();

      // Wolf Head (sniffing downward if 'sniff')
      ctx.save();
      ctx.translate(13, -6);
      if (posture === 'sniff') {
        ctx.rotate(0.45 + Math.sin(c.phase * 6) * 0.08);
      }
      ctx.fillStyle = '#7c8ba1';
      ctx.beginPath();
      ctx.arc(0, 0, 8.6, 0, Math.PI * 2);
      ctx.fill();

      // Longer wolf muzzle
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(1, 1);
      ctx.lineTo(12.5, 3.5);
      ctx.lineTo(1.5, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(3, -2);
      ctx.lineTo(12.5, 3.5);
      ctx.lineTo(1.5, 2);
      ctx.closePath();
      ctx.fill();

      // Nose
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(12, 3, 1.9, 0, Math.PI * 2);
      ctx.fill();

      // Pointed wolf ears
      const earLift = c.excited > 0 ? -2.2 : 0;
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(-6, -6);
      ctx.lineTo(-3, -16 + earLift);
      ctx.lineTo(0.5, -6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#7c8ba1';
      ctx.beginPath();
      ctx.moveTo(-1.5, -6);
      ctx.lineTo(2.5, -17 + earLift);
      ctx.lineTo(5, -5);
      ctx.closePath();
      ctx.fill();

      // Bright amber wolf eye
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(3.5, -1, 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(3.8, -1, 0.95, 0, Math.PI * 2);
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
        ? Math.sin(c.phase * 2) * (Math.abs(c.vx) > 8 ? 2.2 : 0.6)
        : 0;
      ctx.translate(0, bob);

      if (c.onGround) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.ellipse(0, 14, sitting ? 14 : 17, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const shadowScale = Math.max(0.35, 1 - (groundY - c.y) / 160);
        ctx.fillStyle = `rgba(0,0,0,${0.22 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(0, groundY - c.y + 14, 15 * shadowScale, 3 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (c.curled && !sitting) {
        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.ellipse(0, 6, 15, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d45a24';
        ctx.beginPath();
        ctx.ellipse(9, 7, 9, 5.5, -0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fffaf4';
        ctx.beginPath();
        ctx.ellipse(15, 6, 4.5, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.arc(-8, 2, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = scarf1;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(-4, 5, 6, 0.4, 2.2);
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (sitting) {
        // Seated Fox looking up attentively beneath the tree
        const tailWag = Math.sin(c.phase * 4.2) * 0.25;
        ctx.save();
        ctx.translate(-9, 9);
        ctx.rotate(0.2 + tailWag);
        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.ellipse(-9, 0, 11, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fffaf2';
        ctx.beginPath();
        ctx.ellipse(-16, 0, 4.8, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Seated haunches & upright torso
        ctx.fillStyle = '#d45a24';
        ctx.beginPath();
        ctx.ellipse(-3, 7, 10, 7.5, -0.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.ellipse(2, 1, 8.5, 10.5, 0.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff8ef';
        ctx.beginPath();
        ctx.ellipse(6.5, 1, 4.2, 7.5, 0.1, 0, Math.PI * 2);
        ctx.fill();

        // Neatly planted front legs
        ctx.strokeStyle = '#3b241d';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(4, 6);
        ctx.lineTo(5, 14);
        ctx.moveTo(8, 6);
        ctx.lineTo(9, 14);
        ctx.stroke();

        // Scarf
        ctx.strokeStyle = scarf1;
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(1, -6);
        ctx.lineTo(8, -2);
        ctx.stroke();
        ctx.strokeStyle = scarf2;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(2, -4);
        ctx.lineTo(-3, 3);
        ctx.stroke();

        // Tilted head gazing up at the Crow & cheese
        ctx.save();
        ctx.translate(6, -11);
        ctx.rotate(lookingUp ? -0.36 : -0.1);

        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.arc(0, 0, 7.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff8ef';
        ctx.beginPath();
        ctx.moveTo(2, 1);
        ctx.lineTo(13, 2);
        ctx.lineTo(3, 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.moveTo(3, -2);
        ctx.lineTo(13, 2);
        ctx.lineTo(2, 2);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#1e1b18';
        ctx.beginPath();
        ctx.arc(12.5, 1.5, 1.7, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#c85522';
        ctx.beginPath();
        ctx.moveTo(-4, -6);
        ctx.lineTo(-1, -15);
        ctx.lineTo(2, -6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(4, -16);
        ctx.lineTo(6, -5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#14171f';
        ctx.beginPath();
        ctx.arc(4, -1.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(4.5, -2, 0.55, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
        ctx.restore();
        return;
      }

      const tailWag = Math.sin(c.phase * 3.5) * 0.22;
      ctx.save();
      ctx.translate(-12, 2);
      ctx.rotate(-0.35 + tailWag);
      ctx.fillStyle = '#e06d35';
      ctx.beginPath();
      ctx.ellipse(-9, 0, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffaf2';
      ctx.beginPath();
      ctx.ellipse(-16, 0, 5, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const stride = Math.abs(c.vx) > 6 ? Math.sin(c.phase * 2.2) * 5 : 0;
      ctx.strokeStyle = '#3b241d';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-8, 7);
      ctx.lineTo(-9 - stride * 0.6, 14);
      ctx.moveTo(-3, 7);
      ctx.lineTo(-2 + stride * 0.6, 14);
      ctx.moveTo(6, 7);
      ctx.lineTo(5 - stride * 0.6, 14);
      ctx.moveTo(10, 7);
      ctx.lineTo(11 + stride * 0.6, 14);
      ctx.stroke();

      ctx.fillStyle = '#e06d35';
      ctx.beginPath();
      ctx.ellipse(0, 3, 14, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff8ef';
      ctx.beginPath();
      ctx.ellipse(9, 4, 5.5, 6, 0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(6, -3);
      ctx.lineTo(11, 6);
      ctx.stroke();
      ctx.strokeStyle = scarf2;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.lineTo(-1, 6 + Math.sin(c.phase * 2) * 1.5);
      ctx.stroke();

      ctx.fillStyle = '#e06d35';
      ctx.beginPath();
      ctx.arc(11, -5, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff8ef';
      ctx.beginPath();
      ctx.moveTo(12, -4);
      ctx.lineTo(22, -2);
      ctx.lineTo(13, 1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e06d35';
      ctx.beginPath();
      ctx.moveTo(14, -7);
      ctx.lineTo(22, -2);
      ctx.lineTo(13, -3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#1e1b18';
      ctx.beginPath();
      ctx.arc(21.5, -2.5, 1.8, 0, Math.PI * 2);
      ctx.fill();

      const earLift = c.excited > 0 ? -2 : 0;
      ctx.fillStyle = '#c85522';
      ctx.beginPath();
      ctx.moveTo(6, -11);
      ctx.lineTo(9, -20 + earLift);
      ctx.lineTo(12, -11);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e06d35';
      ctx.beginPath();
      ctx.moveTo(10, -11);
      ctx.lineTo(14, -21 + earLift);
      ctx.lineTo(16, -10);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#14171f';
      ctx.beginPath();
      ctx.arc(14.5, -6, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(15, -6.5, 0.55, 0, Math.PI * 2);
      ctx.fill();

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
        // Bunny burrowed in deep snow: twitching long ears + cottontail sticking out of drift!
        drawSnowMound(c.x, groundY + 13, snowColor, 20, 11);
        ctx.save();
        ctx.translate(c.x, groundY + 2);
        ctx.scale(c.facing, 1);
        const earTwitch = Math.sin(c.phase * 7) * 0.24;
        ctx.save();
        ctx.translate(2, 0);
        ctx.rotate(-0.18 + earTwitch);
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.ellipse(0, -7, 2.7, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f9a8d4';
        ctx.beginPath();
        ctx.ellipse(0, -7, 1.3, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.translate(6, 0);
        ctx.rotate(0.14 - earTwitch * 0.8);
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.ellipse(0, -6.5, 2.5, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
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
        ctx.fillStyle = `rgba(0,0,0,${0.24 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(0, groundY - c.y + 11, 11 * shadowScale, 3 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (posture === 'slide') {
        // Aerodynamic snow-belly slide pose with ears swept back
        ctx.translate(0, 4);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-13, 1, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f4f7fb';
        ctx.beginPath();
        ctx.ellipse(0, 2, 13, 6.2, 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = scarf1;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(5, -2);
        ctx.lineTo(-4, 2);
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(10, -2, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(6, -6);
        ctx.rotate(-1.25);
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.ellipse(0, -7, 2.5, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f9a8d4';
        ctx.beginPath();
        ctx.ellipse(0, -7, 1.2, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(12.2, -3, 1.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(15.6, -1.5, 1.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (posture === 'tease') {
        ctx.translate(0, -Math.abs(Math.sin(c.phase * 7)) * 3.5);
      }

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-10, 3, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f4f7fb';
      ctx.beginPath();
      ctx.ellipse(0, 2, 10, 8.5, posture === 'howl' ? -0.35 : -0.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(3, -3);
      ctx.lineTo(8, 3);
      ctx.stroke();

      ctx.save();
      ctx.translate(6, -6);
      if (posture === 'howl') {
        ctx.rotate(-0.42);
      }
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(0, 0, 6.8, 0, Math.PI * 2);
      ctx.fill();

      const earWiggle =
        posture === 'tease'
          ? Math.sin(c.phase * 8) * 0.35
          : Math.sin(c.phase * 3) * 0.14;
      ctx.save();
      ctx.translate(-2, -5);
      ctx.rotate(-0.2 + earWiggle);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(0, -7, 2.7, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f9a8d4';
      ctx.beginPath();
      ctx.ellipse(0, -7, 1.3, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(1, -5);
      ctx.rotate(0.1 - earWiggle * 0.6);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(0, -6.5, 2.5, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(2.5, -0.8, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(6.2, 0.8, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    };

    const drawOwl = (c: CritterState, scarf1: string) => {
      ctx.save();
      ctx.translate(c.x, c.y);

      const flying = Math.hypot(c.vx, c.vy) > 16;
      const wingFlap = flying ? Math.sin(c.phase * 10) * 10 : 0;

      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.ellipse(-11, -1 + wingFlap * 0.35, 8, 4.5, flying ? -0.4 + wingFlap * 0.04 : 0.7, 0, Math.PI * 2);
      ctx.ellipse(11, -1 + wingFlap * 0.35, 8, 4.5, flying ? 0.4 - wingFlap * 0.04 : -0.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 13, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#94a3b8';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(i * 4, 5, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-7, -3);
      ctx.quadraticCurveTo(0, 0, 7, -3);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-4.2, -6.5, 4.2, 0, Math.PI * 2);
      ctx.arc(4.2, -6.5, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(-4, -6.5, 2.3, 0, Math.PI * 2);
      ctx.arc(4, -6.5, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-4, -6.5, 1.2, 0, Math.PI * 2);
      ctx.arc(4, -6.5, 1.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(-2, -4.5);
      ctx.lineTo(2, -4.5);
      ctx.lineTo(0, -1.8);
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
      time: number
    ) => {
      const sprite = getRealisticSpruceSprite(snowColor);
      ctx.drawImage(sprite, Math.round(treeX - 94), Math.round(taskbarTop - 198));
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

      const flap = isFlying ? Math.sin(wingPhase) * 12 : 0;
      const cawOpen = beakOpen ? 0.38 : 0;

      // Tail feathers
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(-9, 2);
      ctx.lineTo(-22, 7);
      ctx.lineTo(-19, 1);
      ctx.closePath();
      ctx.fill();

      // Perch feet when landed
      if (!isFlying) {
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-2, 7);
        ctx.lineTo(-3, 14);
        ctx.moveTo(3, 7);
        ctx.lineTo(2, 14);
        ctx.stroke();
      }

      // Sleek crow body
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(0, 1, 12, 7.5, -0.2, 0, Math.PI * 2);
      ctx.fill();

      // Wing (animated flap when flying, glossy slate fold when perched)
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      if (isFlying) {
        ctx.moveTo(-4, -1);
        ctx.quadraticCurveTo(-8, -16 + flap, 7, -10 + flap * 0.7);
        ctx.lineTo(4, 2);
      } else {
        ctx.ellipse(-2, 1, 9, 4.5, -0.22, 0, Math.PI * 2);
      }
      ctx.closePath();
      ctx.fill();

      // Head
      ctx.save();
      ctx.translate(9, -6);
      if (beakOpen) {
        ctx.rotate(-0.22);
      }

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.fill();

      // Upper & lower beak (opens on caw!)
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(4, -2.5);
      ctx.lineTo(14.5, -1 - cawOpen * 4);
      ctx.lineTo(4, 0.3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(4, 0.3);
      ctx.lineTo(13.5, 1.2 + cawOpen * 5);
      ctx.lineTo(4, 2.2);
      ctx.closePath();
      ctx.fill();

      // Watchful eye
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(2.5, -1.6, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#020617';
      ctx.beginPath();
      ctx.arc(2.8, -1.6, 0.7, 0, Math.PI * 2);
      ctx.fill();

      // Cheese wedge held in beak until Crow caws
      if (hasCheese) {
        drawCheese(14, 0.5, 0.12, 0.95);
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
      const dir = sm.side === 'left' ? 1 : -1;
      const bob = Math.sin(sm.bobPhase) * 1.5;
      ctx.translate(x, groundY + bob);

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
      ctx.arc(0, -33, 1.8, 0, Math.PI * 2);
      ctx.arc(0, -26, 1.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#5c4033';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-dir * 13, -31);
      ctx.lineTo(-dir * 25, -24);
      ctx.stroke();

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

      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(-11, -42);
      ctx.lineTo(11, -42);
      ctx.stroke();
      ctx.strokeStyle = scarf2;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(dir * 6, -42);
      ctx.lineTo(dir * 10, -29);
      ctx.stroke();

      ctx.fillStyle = gradBot;
      ctx.beginPath();
      ctx.arc(0, -52, 11.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-3.8, -55, 1.5, 0, Math.PI * 2);
      ctx.arc(3.8, -55, 1.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(0, -53);
      ctx.lineTo(dir * 11, -51);
      ctx.lineTo(0, -49.5);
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
      const taskbarTop = h - 40;
      const groundY = taskbarTop - 13;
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

      // 1. Draw Uneven Wind-Sculpted Snowdrifts on Desktop Icons, Window Titlebars & Taskbar
      if (st.snowCapsOnIcons) {
        s.surfaces.forEach((surf) => {
          relaxSnowDrifts(surf, liveWind, dt);
          drawSnowSurfaceDrift(surf, currentTheme.snowColor);
        });
      }

      // 2. Update & Draw Natural Turbulent Snowflakes (and settle onto surfaces!)
      syncFlakeCount(st.snowDensity, w, h);
      for (let i = 0; i < s.flakes.length; i++) {
        const f = s.flakes[i];
        f.phase += dt * f.wobbleFreq;
        f.tilt += f.spin * dt;

        // Multi-harmonic organic flutter + wind gusts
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

        // Check if flake lands on any element snowdrift surface
        let settled = false;
        if (st.snowCapsOnIcons && f.z > 0.36) {
          s.surfaces.forEach((surf) => {
            if (settled) return;
            if (f.x >= surf.x && f.x <= surf.x + surf.width) {
              if (prevY <= surf.y + 3 && f.y >= surf.y - 2) {
                depositSnowOntoSurface(surf, f.x, 0.32 + f.r * 0.14, liveWind);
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

      // 5. Interactive Critters (+ Autonomous Chase & "Crow and Fox" Fable outside lower zone)
      if (st.crittersEnabled) {
        s.cursor.idleTime += dt;
        const play = st.critterPlayfulness;
        const mouseInCritterZone = s.cursor.inside && s.cursor.y >= taskbarTop - 175;
        const cursorActive = mouseInCritterZone && s.cursor.idleTime < 7.5 && play > 0.1;

        const fable = s.fable;
        fable.treeX = Math.max(245, Math.min(w - 165, w * 0.74));
        const perchX = fable.treeX - 24;
        const perchY = taskbarTop - 129;
        const sitX = fable.treeX - 42;
        if (fable.bubbleTimer > 0) {
          fable.bubbleTimer = Math.max(0, fable.bubbleTimer - dt);
        }

        // Render snowy winter spruce tree with red star whenever critters roam below
        const showSpruce =
          st.activeCritters.fox || st.activeCritters.wolf || st.activeCritters.bunny;
        if (showSpruce) {
          drawFairyTree(fable.treeX, taskbarTop, currentTheme.snowColor, frameAcc);
        }
        if (!st.activeCritters.fox) {
          fable.phase = 'IDLE';
          fable.foxSitting = false;
          fable.foxLookingUp = false;
        }

        // Update Fox & Crow Fable when Fox is active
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
            if (!cursorActive) {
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
            if (Math.abs(s.fox.x - sitX) < 12 && fable.timer >= 1.55) {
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

            if (fable.cheeseY >= groundY - 46 && s.fox.onGround && fable.timer < 1.2) {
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
            if (fable.timer >= 1.65) {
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
              fable.cooldown = 11 + Math.random() * 5;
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
            // Trotting & sniffing around looking for cheese outside lower zone
            fox.curled = false;
            fable.foxSitting = false;
            fable.foxLookingUp = false;
            const sniffPulse = Math.sin(frameAcc * 1.4) > 0.78;
            if (sniffPulse) {
              fox.vx *= 0.85;
            } else {
              if (fox.x < 95) fox.facing = 1;
              if (fox.x > w - 115) fox.facing = -1;
              fox.vx = fox.facing * 58;
            }
          }

          fox.x += fox.vx * dt;
          fox.x = Math.max(85, Math.min(w - 95, fox.x));
          if (!fox.onGround) {
            fox.vy += 640 * dt;
            fox.y += fox.vy * dt;
            if (fox.y >= groundY) {
              fox.y = groundY;
              fox.vy = 0;
              fox.onGround = true;
              spawnSnowBurst(fox.x, groundY + 10, 4);
            }
          } else {
            fox.y = groundY;
          }
          fox.phase += dt * (2.5 + Math.abs(fox.vx) * 0.05);
          drawFox(
            fox,
            currentTheme.scarfPrimary,
            currentTheme.scarfSecondary,
            groundY,
            fable.foxSitting,
            fable.foxLookingUp
          );

          // Draw Crow & falling cheese wedge + speech cue
          drawCrow(fable);
          if (fable.phase === 'CHEESE_FALLING') {
            drawCheese(fable.cheeseX, fable.cheeseY, fable.cheeseRot, 1.05);
          }
          if (fable.bubbleTimer > 0 && fable.bubbleText) {
            const bx =
              fable.bubbleTarget === 'crow'
                ? fable.crowX - 24
                : fox.x + fox.facing * 18;
            const by =
              fable.bubbleTarget === 'crow' ? fable.crowY - 22 : fox.y - 28;
            drawSpeechBubble(bx, by, fable.bubbleText, fable.bubbleTimer);
          }
        }

        // Rotating autonomous animations for Wolf & Bunny outside the lower cursor zone!
        const wb = s.wbScene;
        if (wb.bubbleWolfTimer > 0) wb.bubbleWolfTimer = Math.max(0, wb.bubbleWolfTimer - dt);
        if (wb.bubbleBunnyTimer > 0) wb.bubbleBunnyTimer = Math.max(0, wb.bubbleBunnyTimer - dt);
        if (wb.guardBubbleTimer > 0) wb.guardBubbleTimer = Math.max(0, wb.guardBubbleTimer - dt);

        const tbSurf = s.surfaces.get('taskbar');
        let avgTaskbarSnow = 0;
        if (tbSurf && tbSurf.bins.length > 0) {
          let sum = 0;
          for (let i = 0; i < tbSurf.bins.length; i++) sum += tbSurf.bins[i];
          avgTaskbarSnow = sum / tbSurf.bins.length;
        }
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
            if (wb.toyBallY >= groundY + 4) {
              wb.toyBallY = groundY + 4;
              const goingToWolf = wb.toyBallVx > 0;
              wb.toyBallTarget = goingToWolf ? 'bunny' : 'wolf';
              const destX = goingToWolf ? s.bunny.x : s.wolf.x;
              const flightT = 0.72;
              wb.toyBallVx = (destX - wb.toyBallX) / flightT;
              wb.toyBallVy = -200;
              spawnSnowBurst(wb.toyBallX, groundY + 6, 5, '#e0f2fe');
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
              if (cand === 'tree_scare' && fable.phase !== 'IDLE') continue;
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
                    if (Math.random() < 0.09) spawnSnowBurst(wolf.x, groundY + 4, 2, currentTheme.snowColor);
                    if (wb.subTimer > 3.2) {
                      wb.subPhase = 2;
                      wb.subTimer = 0;
                      wb.wolfPosture = 'normal';
                      wolf.vy = -215;
                      wolf.onGround = false;
                      spawnSnowBurst(wolf.x, groundY + 8, 18, currentTheme.snowColor);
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
                  if (Math.abs(toBase) > 12 && wolf.y >= groundY - 2) {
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
                // Wolf watches from below while Bunny climbs the spruce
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
                    spawnSnowBurst(wolf.x + wolf.facing * 14, groundY + 10, 12, currentTheme.snowColor);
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
                  wb.toyBallY = groundY - 4;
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
            if (wolf.y >= groundY - 1) {
              wolf.y = groundY - 1;
              wolf.vy = 0;
              wolf.onGround = true;
              spawnSnowBurst(wolf.x, groundY + 10, 5);
            }
          } else {
            wolf.y = groundY - 1;
          }
          wolf.phase += dt * (2.6 + Math.abs(wolf.vx) * 0.045);
          drawWolf(
            wolf,
            currentTheme.scarfPrimary,
            currentTheme.scarfSecondary,
            groundY,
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
              s.pawPrints.push({ x: b.x, y: groundY + 10, life: 2.5, facing: b.facing });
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
                  s.pawPrints.push({ x: b.x, y: groundY + 10, life: 2.5, facing: b.facing });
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
                    if (Math.random() < 0.09) spawnSnowBurst(b.x, groundY + 4, 2, currentTheme.snowColor);
                    if (wb.subTimer > 3.2) {
                      wb.subPhase = 2;
                      wb.subTimer = 0;
                      wb.bunnyPosture = 'normal';
                      b.vy = -210;
                      b.vx = 85;
                      b.onGround = false;
                      spawnSnowBurst(b.x, groundY + 8, 18, currentTheme.snowColor);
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
                  if (Math.abs(toBase) > 16 && b.y >= groundY - 2 && b.onGround && b.pounceCooldown <= 0) {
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
                    spawnSnowBurst(b.x - 10, groundY + 10, 2, '#bae6fd', -b.vx * 0.3, -10);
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
            if (b.y >= groundY + 3) {
              b.y = groundY + 3;
              b.vx = 0;
              b.vy = 0;
              b.onGround = true;
            }
          } else {
            if (wb.bunnyPosture === 'slide') {
              b.x += b.vx * dt;
            }
            b.y = groundY + 3;
          }
          b.x = Math.max(85, Math.min(w - 95, b.x));
          b.phase += dt * 3;
          drawBunny(b, currentTheme.scarfPrimary, groundY, wb.bunnyPosture, currentTheme.snowColor);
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

      // 6. Snowmen & Independent Snowballs Toggle
      if (st.snowmenEnabled) {
        const visibleSnowmen =
          st.monitorLayout === 'single' ? [s.snowmen[1]] : s.snowmen;

        if (st.snowballsEnabled) {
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
          const sx = sm.side === 'left' ? 46 : w - 46;
          if (sm.throwing && st.snowballsEnabled) {
            sm.windup += dt * 2.1;
            if (sm.windup >= 1) {
              sm.throwing = false;
              sm.windup = 0;
              launchSnowballFrom(sm, w, h);
            }
          }
          drawSnowman(
            sm,
            sx,
            groundY,
            currentTheme.scarfPrimary,
            currentTheme.scarfSecondary
          );
        });
      }

      // 7. Flying 3D Snowballs -> Frost Splats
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

    if (dragRef.current.active) {
      setWindowPos({
        x: Math.max(110, Math.min(rect.width - 340, x - dragRef.current.offsetX)),
        y: Math.max(16, Math.min(rect.height - 230, y - dragRef.current.offsetY)),
      });
    }
  };

  const handleStageMouseUp = () => {
    dragRef.current.active = false;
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

    if (settings.enabled && settings.snowmenEnabled && settings.snowballsEnabled) {
      const groundY = s.height - 53;
      const visibleSnowmen =
        settings.monitorLayout === 'single' ? [s.snowmen[1]] : s.snowmen;
      for (const sm of visibleSnowmen) {
        const sx = sm.side === 'left' ? 46 : s.width - 46;
        if (Math.hypot(x - sx, y - (groundY - 28)) < 38) {
          sm.throwing = true;
          sm.windup = 0.01;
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

  return (
    <div className="relative w-full">
      <div
        ref={stageRef}
        onMouseMove={handleStageMouseMove}
        onMouseLeave={() => {
          simRef.current.cursor.inside = false;
          dragRef.current.active = false;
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
