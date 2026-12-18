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
  spin: number;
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
  windup: number; // 0..1 when winding up a throw
  throwing: boolean;
  bobPhase: number;
}

const DESKTOP_ICONS = [
  { id: 'pc', label: 'Этот компьютер', icon: HardDrive, accent: 'text-sky-300' },
  { id: 'trash', label: 'Корзина', icon: Trash2, accent: 'text-slate-300' },
  { id: 'rust', label: 'Сказка · Rust', icon: FileCode2, accent: 'text-amber-300' },
  { id: 'folder', label: 'Ресурсы зимы', icon: Folder, accent: 'text-amber-200' },
  { id: 'music', label: 'Плейлист.m3u', icon: Music, accent: 'text-emerald-300' },
];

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
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [selectedIcon, setSelectedIcon] = useState<string | null>(null);
  const [wallpaperError, setWallpaperError] = useState(false);
  const [nowClock, setNowClock] = useState(() => new Date());
  const [windowPos, setWindowPos] = useState({ x: 240, y: 68 });
  const dragRef = useRef<{ active: boolean; offsetX: number; offsetY: number }>({
    active: false,
    offsetX: 0,
    offsetY: 0,
  });

  // Live simulation mutable state kept in ref for 60fps zero-re-render performance
  const simRef = useRef({
    flakes: [] as SnowflakeParticle[],
    bursts: [] as BurstParticle[],
    snowballs: [] as FlyingSnowball[],
    splats: [] as FrostSplat[],
    pawPrints: [] as PawPrint[],
    cursor: { x: -999, y: -999, vx: 0, vy: 0, inside: false, idleTime: 0 },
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
    snowballTimer: 3.2,
    iconSnowFactor: 0.75,
    garlandMouseEnergy: 0,
    width: 960,
    height: 540,
  });

  const theme = THEMES[settings.themeId];
  const monitorCount =
    settings.monitorLayout === 'single' ? 1 : settings.monitorLayout === 'dual' ? 2 : 3;

  useEffect(() => {
    setWallpaperError(false);
  }, [settings.themeId]);

  useEffect(() => {
    const id = window.setInterval(() => setNowClock(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  // Trigger snowball from external button / tray
  useEffect(() => {
    if (snowballSignal === 0) return;
    const s = simRef.current;
    const sm = s.snowmen[Math.random() < 0.5 ? 0 : 1];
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

  const spawnSnowBurst = (x: number, y: number, count: number, color = '#ffffff') => {
    const s = simRef.current;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 140;
      s.bursts.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 35,
        life: 0.65 + Math.random() * 0.45,
        maxLife: 1.1,
        r: 2 + Math.random() * 2.5,
        color,
      });
    }
  };

  // Main Canvas2D animation loop (respecting FPS cap and reduced motion)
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
        const z = 0.3 + Math.random() * 0.7;
        flakes.push({
          x: Math.random() * w,
          y: Math.random() * h,
          z,
          r: 1.2 + z * 3.1,
          vy: 24 + z * 48,
          vx: (Math.random() - 0.5) * 14,
          phase: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 1.5,
        });
      }
      if (flakes.length > targetCount) {
        flakes.length = targetCount;
      }
    };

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

    const drawFox = (c: CritterState, scarf1: string, scarf2: string, groundY: number) => {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.facing, 1);

      const bob = c.onGround ? Math.sin(c.phase * 2) * (Math.abs(c.vx) > 8 ? 2.2 : 0.6) : 0;
      ctx.translate(0, bob);

      // Soft shadow on taskbar top
      if (c.onGround) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.ellipse(0, 14, 17, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const shadowScale = Math.max(0.35, 1 - (groundY - c.y) / 160);
        ctx.fillStyle = `rgba(0,0,0,${0.22 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(0, groundY - c.y + 14, 15 * shadowScale, 3 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (c.curled) {
        // Curled sleeping fox
        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.ellipse(0, 6, 15, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        // Fluffy curled tail
        ctx.fillStyle = '#d45a24';
        ctx.beginPath();
        ctx.ellipse(9, 7, 9, 5.5, -0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fffaf4';
        ctx.beginPath();
        ctx.ellipse(15, 6, 4.5, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Head tucked
        ctx.fillStyle = '#e06d35';
        ctx.beginPath();
        ctx.arc(-8, 2, 7.5, 0, Math.PI * 2);
        ctx.fill();
        // Scarf
        ctx.strokeStyle = scarf1;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(-4, 5, 6, 0.4, 2.2);
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Tail wag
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

      // Legs (animated trot)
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

      // Body
      ctx.fillStyle = '#e06d35';
      ctx.beginPath();
      ctx.ellipse(0, 3, 14, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // White chest
      ctx.fillStyle = '#fff8ef';
      ctx.beginPath();
      ctx.ellipse(9, 4, 5.5, 6, 0.2, 0, Math.PI * 2);
      ctx.fill();

      // Knitted scarf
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

      // Head
      ctx.fillStyle = '#e06d35';
      ctx.beginPath();
      ctx.arc(11, -5, 8, 0, Math.PI * 2);
      ctx.fill();

      // Snout + white cheeks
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

      // Nose
      ctx.fillStyle = '#1e1b18';
      ctx.beginPath();
      ctx.arc(21.5, -2.5, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Perked Ears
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

      // Eye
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

    const drawBunny = (c: CritterState, scarf1: string, groundY: number) => {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.facing, 1);

      const shadowScale = c.onGround ? 1 : Math.max(0.4, 1 - (groundY - c.y) / 120);
      ctx.fillStyle = `rgba(0,0,0,${0.24 * shadowScale})`;
      ctx.beginPath();
      ctx.ellipse(0, groundY - c.y + 11, 11 * shadowScale, 3 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tail puff
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-10, 3, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Body
      ctx.fillStyle = '#f4f7fb';
      ctx.beginPath();
      ctx.ellipse(0, 2, 10, 8.5, -0.15, 0, Math.PI * 2);
      ctx.fill();

      // Scarf
      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(3, -3);
      ctx.lineTo(8, 3);
      ctx.stroke();

      // Head
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(6, -6, 6.8, 0, Math.PI * 2);
      ctx.fill();

      // Long ears
      const earWiggle = Math.sin(c.phase * 3) * 0.14;
      ctx.save();
      ctx.translate(4, -11);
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
      ctx.translate(7, -11);
      ctx.rotate(0.1 - earWiggle * 0.6);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(0, -6.5, 2.5, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Eye & pink nose
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(8.5, -6.8, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(12.2, -5.2, 1.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const drawOwl = (c: CritterState, scarf1: string) => {
      ctx.save();
      ctx.translate(c.x, c.y);

      const flying = Math.hypot(c.vx, c.vy) > 16;
      const wingFlap = flying ? Math.sin(c.phase * 10) * 10 : 0;

      // Wings
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.ellipse(-11, -1 + wingFlap * 0.35, 8, 4.5, flying ? -0.4 + wingFlap * 0.04 : 0.7, 0, Math.PI * 2);
      ctx.ellipse(11, -1 + wingFlap * 0.35, 8, 4.5, flying ? 0.4 - wingFlap * 0.04 : -0.7, 0, Math.PI * 2);
      ctx.fill();

      // Body
      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 13, 0, 0, Math.PI * 2);
      ctx.fill();

      // Belly speckles
      ctx.fillStyle = '#94a3b8';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(i * 4, 5, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Cute scarf
      ctx.strokeStyle = scarf1;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-7, -3);
      ctx.quadraticCurveTo(0, 0, 7, -3);
      ctx.stroke();

      // Facial disc
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-4.2, -6.5, 4.2, 0, Math.PI * 2);
      ctx.arc(4.2, -6.5, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Amber eyes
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

      // Beak
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(-2, -4.5);
      ctx.lineTo(2, -4.5);
      ctx.lineTo(0, -1.8);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    };

    const drawSnowman = (sm: SnowmanState, x: number, groundY: number, scarf1: string, scarf2: string) => {
      ctx.save();
      const dir = sm.side === 'left' ? 1 : -1;
      const bob = Math.sin(sm.bobPhase) * 1.5;
      ctx.translate(x, groundY + bob);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 12, 23, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bottom ball
      const gradBot = ctx.createRadialGradient(-5, -8, 4, 0, -4, 24);
      gradBot.addColorStop(0, '#ffffff');
      gradBot.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = gradBot;
      ctx.beginPath();
      ctx.arc(0, -4, 20, 0, Math.PI * 2);
      ctx.fill();

      // Middle ball
      ctx.fillStyle = gradBot;
      ctx.beginPath();
      ctx.arc(0, -29, 15, 0, Math.PI * 2);
      ctx.fill();

      // Coal buttons
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, -33, 1.8, 0, Math.PI * 2);
      ctx.arc(0, -26, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Twig arms (animate throwing arm!)
      ctx.strokeStyle = '#5c4033';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      // Back arm
      ctx.moveTo(-dir * 13, -31);
      ctx.lineTo(-dir * 25, -24);
      ctx.stroke();

      // Throwing arm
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

      // Scarf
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

      // Head
      ctx.fillStyle = gradBot;
      ctx.beginPath();
      ctx.arc(0, -52, 11.5, 0, Math.PI * 2);
      ctx.fill();

      // Eyes & smile
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-3.8, -55, 1.5, 0, Math.PI * 2);
      ctx.arc(3.8, -55, 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Carrot nose
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(0, -53);
      ctx.lineTo(dir * 11, -51);
      ctx.lineTo(0, -49.5);
      ctx.closePath();
      ctx.fill();

      // Bucket / Winter Hat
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

      // Soft frosted glass halo
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, splat.radius * 1.35);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      grad.addColorStop(0.55, 'rgba(218, 240, 255, 0.58)');
      grad.addColorStop(1, 'rgba(186, 224, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, splat.radius * 1.35, 0, Math.PI * 2);
      ctx.fill();

      // Jagged snow crystal rays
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

      // Center thick snow clump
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

      // Measure FPS every 500ms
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
                (st.snowDensity / 180) * 0.45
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

      // 1. Update & Draw Snowflakes
      syncFlakeCount(st.snowDensity, w, h);
      ctx.save();
      for (let i = 0; i < s.flakes.length; i++) {
        const f = s.flakes[i];
        f.phase += dt * 1.6;
        const drift = Math.sin(f.phase) * 14 * f.z + st.windStrength * 52 * f.z;

        // Subtle cursor wind swirl
        if (s.cursor.inside) {
          const dx = f.x - s.cursor.x;
          const dy = f.y - s.cursor.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 4200 && distSq > 4) {
            const push = (1 - distSq / 4200) * 55;
            f.x += (dx / Math.sqrt(distSq)) * push * dt;
            f.y += (dy / Math.sqrt(distSq)) * push * 0.4 * dt;
          }
        }

        f.x += (f.vx + drift) * dt * motionMult;
        f.y += f.vy * dt * motionMult;

        if (f.y > taskbarTop + 4) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        if (f.x > w + 10) f.x = -8;
        if (f.x < -10) f.x = w + 8;

        ctx.fillStyle = currentTheme.snowColor;
        ctx.globalAlpha = 0.35 + f.z * 0.62;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Taskbar Garlands (catenary arcs across each monitor's taskbar)
      if (st.garlandsEnabled) {
        const palette = GARLAND_PALETTES[st.garlandMode];
        const mCount =
          st.monitorLayout === 'single' ? 1 : st.monitorLayout === 'dual' ? 2 : 3;
        const monW = w / mCount;
        s.garlandMouseEnergy = Math.max(0, s.garlandMouseEnergy - dt * 1.4);

        for (let m = 0; m < mCount; m++) {
          const startX = m * monW + 6;
          const endX = (m + 1) * monW - 6;
          const span = endX - startX;
          const arcs = Math.max(3, Math.round(span / 135));
          const arcW = span / arcs;

          // Wire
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

          // Glowing bulbs along the wire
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
                0.55 +
                0.45 *
                  Math.sin(frameAcc * 3.1 + a * 1.7 + b * 0.95);
              const alpha = twinkle * st.garlandBrightness;

              // Outer halo
              const glow = ctx.createRadialGradient(bx + sway, by + 3, 0, bx + sway, by + 3, 14);
              glow.addColorStop(0, `${color}aa`);
              glow.addColorStop(1, `${color}00`);
              ctx.globalAlpha = alpha * 0.85;
              ctx.fillStyle = glow;
              ctx.beginPath();
              ctx.arc(bx + sway, by + 3, 14, 0, Math.PI * 2);
              ctx.fill();

              // Bulb glass
              ctx.globalAlpha = 0.4 + alpha * 0.6;
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.ellipse(bx + sway, by + 3, 3.1, 4.3, sway * 0.08, 0, Math.PI * 2);
              ctx.fill();

              // Tiny hot filament core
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

      // 3. Paw prints fade along taskbar edge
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

      // 4. Interactive Critters chasing / playing with cursor
      if (st.crittersEnabled) {
        s.cursor.idleTime += dt;
        const play = st.critterPlayfulness;

        // Fox AI
        if (st.activeCritters.fox) {
          const fox = s.fox;
          fox.excited = Math.max(0, fox.excited - dt);
          fox.pounceCooldown = Math.max(0, fox.pounceCooldown - dt);

          const dx = s.cursor.inside ? s.cursor.x - fox.x : 0;
          const dy = s.cursor.inside ? s.cursor.y - fox.y : 0;
          const absDx = Math.abs(dx);

          if (s.cursor.inside && s.cursor.idleTime < 7 && play > 0.1) {
            fox.curled = false;
            if (absDx > 24) {
              const targetSpeed = Math.sign(dx) * (95 + play * 130);
              fox.vx += (targetSpeed - fox.vx) * Math.min(1, dt * 6);
              fox.facing = Math.sign(dx);
            } else {
              fox.vx *= 0.85;
              // Playful pounce up toward cursor!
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
          } else {
            // Gentle patrol or curl up
            if (s.cursor.idleTime > 8) {
              fox.vx *= 0.9;
              if (Math.abs(fox.vx) < 4) fox.curled = true;
            } else {
              fox.curled = false;
              if (Math.abs(fox.vx) < 15) fox.vx = fox.facing * 42;
              if (fox.x < 95) fox.facing = 1;
              if (fox.x > w - 110) fox.facing = -1;
              fox.vx = fox.facing * 42;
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
          drawFox(fox, currentTheme.scarfPrimary, currentTheme.scarfSecondary, groundY);
        }

        // Bunny AI
        if (st.activeCritters.bunny) {
          const b = s.bunny;
          b.pounceCooldown = Math.max(0, b.pounceCooldown - dt);
          const dx = s.cursor.inside ? s.cursor.x - b.x : 0;

          if (b.onGround && b.pounceCooldown <= 0) {
            if (s.cursor.inside && Math.abs(dx) > 36 && s.cursor.idleTime < 8) {
              b.facing = Math.sign(dx);
              b.vx = b.facing * (70 + play * 75);
              b.vy = -(135 + Math.random() * 55);
              b.onGround = false;
              b.pounceCooldown = 0.45 + Math.random() * 0.35;
              s.pawPrints.push({ x: b.x, y: groundY + 10, life: 2.5, facing: b.facing });
            } else if (Math.random() < 0.025) {
              b.facing = b.x < 140 ? 1 : b.x > w - 140 ? -1 : Math.random() < 0.5 ? 1 : -1;
              b.vx = b.facing * 52;
              b.vy = -125;
              b.onGround = false;
              b.pounceCooldown = 1.2 + Math.random() * 1.4;
            }
          }

          if (!b.onGround) {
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
            b.y = groundY + 3;
          }
          b.x = Math.max(85, Math.min(w - 95, b.x));
          b.phase += dt * 3;
          drawBunny(b, currentTheme.scarfPrimary, groundY);
        }

        // Snowy Owl AI
        if (st.activeCritters.owl) {
          const owl = s.owl;
          const perchX = st.showDesktopWindow
            ? Math.min(w - 80, windowPos.x + 280)
            : w * 0.72;
          const perchY = st.showDesktopWindow ? Math.max(28, windowPos.y - 12) : 64;

          const targetX =
            s.cursor.inside && s.cursor.idleTime < 5
              ? s.cursor.x + Math.sin(frameAcc * 1.9) * 58
              : perchX;
          const targetY =
            s.cursor.inside && s.cursor.idleTime < 5
              ? Math.max(26, Math.min(groundY - 48, s.cursor.y - 44 + Math.cos(frameAcc * 2.3) * 24))
              : perchY;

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

      // 5. Snowmen & Screen Snowball Throws
      if (st.snowmenEnabled) {
        const freqSeconds =
          st.snowballFrequency === 'rare'
            ? 10.5
            : st.snowballFrequency === 'normal'
            ? 6.2
            : 3.1;
        s.snowballTimer -= dt;
        if (s.snowballTimer <= 0) {
          s.snowballTimer = freqSeconds * (0.75 + Math.random() * 0.5);
          const activeSnowmen = st.monitorLayout === 'single' ? [s.snowmen[1]] : s.snowmen;
          const chosen = activeSnowmen[Math.floor(Math.random() * activeSnowmen.length)];
          chosen.throwing = true;
          chosen.windup = 0.01;
        }

        const visibleSnowmen =
          st.monitorLayout === 'single' ? [s.snowmen[1]] : s.snowmen;
        visibleSnowmen.forEach((sm) => {
          sm.bobPhase += dt * 1.8;
          const sx = sm.side === 'left' ? 46 : w - 46;
          if (sm.throwing) {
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

      // 6. Flying 3D Snowballs -> Frost Splats on Screen Glass
      for (let i = s.snowballs.length - 1; i >= 0; i--) {
        const sb = s.snowballs[i];
        sb.progress += dt * sb.speed;
        const t = Math.min(1, sb.progress);
        const arcY = -Math.sin(t * Math.PI) * 95;
        const x = sb.startX + (sb.targetX - sb.startX) * t;
        const y = sb.startY + (sb.targetY - sb.startY) * t + arcY;
        const radius = 6 + t * 26;

        // Motion shadow + snowball sphere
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

      // 7. Frost Splats melting on screen
      for (let i = s.splats.length - 1; i >= 0; i--) {
        const sp = s.splats[i];
        sp.life -= dt;
        if (sp.life <= 0) {
          s.splats.splice(i, 1);
          continue;
        }
        drawFrostSplat(sp);
      }

      // 8. Burst particles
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
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [onStatsUpdate, settings.monitorLayout, settings.showDesktopWindow, windowPos.x, windowPos.y]);

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const c = simRef.current.cursor;
    c.vx = x - c.x;
    c.vy = y - c.y;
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

    // 1. Check if user clicked a frost splat to wipe it off
    for (let i = s.splats.length - 1; i >= 0; i--) {
      const sp = s.splats[i];
      if (Math.hypot(x - sp.x, y - sp.y) < sp.radius * 1.2) {
        s.splats.splice(i, 1);
        spawnSnowBurst(sp.x, sp.y, 10, '#e0f2fe');
        festiveAudio.playChime(5);
        return;
      }
    }

    // 2. Check if user clicked a critter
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
    }

    // 3. Check if user clicked a snowman -> trigger immediate snowball throw!
    if (settings.enabled && settings.snowmenEnabled) {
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

  return (
    <div className="relative w-full">
      {/* Monitor Frame */}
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
        {/* Multi-monitor backdrop grid */}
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
                  src={theme.wallpaperUrl}
                  alt={theme.name}
                  referrerPolicy="no-referrer"
                  onError={() => setWallpaperError(true)}
                  className="h-full w-full object-cover"
                  draggable={false}
                />
              )}

              {/* Subtle monitor bezel tag when multi-monitor is active */}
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

        {/* Desktop Shortcut Icons on Primary Monitor with Snow Caps */}
        <div className="absolute top-4 left-4 z-10 flex flex-col gap-2.5">
          {DESKTOP_ICONS.map((item) => {
            const IconComp = item.icon;
            const isSel = selectedIcon === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  festiveAudio.unlock();
                  setSelectedIcon(item.id);
                  const rect = e.currentTarget.getBoundingClientRect();
                  const stageRect = stageRef.current?.getBoundingClientRect();
                  if (stageRect) {
                    spawnSnowBurst(
                      rect.left - stageRect.left + rect.width / 2,
                      rect.top - stageRect.top + 4,
                      6
                    );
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
                {/* Snow cap on desktop icon */}
                {settings.enabled && settings.snowCapsOnIcons && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0.5 left-3 right-3 h-2 rounded-t-full rounded-b-sm bg-gradient-to-b from-white to-sky-100/90 opacity-90 shadow-sm"
                  />
                )}
                <IconComp
                  className={`h-7 w-7 drop-shadow-md ${item.accent}`}
                />
                <span
                  className={`text-[11px] leading-tight line-clamp-2 ${
                    theme.isLightBackdrop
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

        {/* Movable Windows 10 Window with Snow Cap on Titlebar */}
        {settings.showDesktopWindow && (
          <div
            style={{
              transform: `translate3d(${windowPos.x}px, ${windowPos.y}px, 0)`,
            }}
            onClick={(e) => e.stopPropagation()}
            className="absolute top-0 left-0 z-10 w-[320px] rounded-md border border-slate-700/80 bg-[#0f172a]/92 shadow-2xl backdrop-blur-md"
          >
            {/* Snow drift resting on window top edge */}
            {settings.enabled && settings.snowCapsOnIcons && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-2 left-2 right-12 h-2.5 rounded-t-full bg-gradient-to-b from-white via-sky-50 to-sky-100/85 opacity-95 shadow"
              />
            )}

            {/* Draggable Win10 Titlebar */}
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
                С Новым годом на Windows 10!
              </p>
              <p className="text-slate-300">
                Попробуйте поводить мышкой рядом со зверятами — лисичка и зайчик
                побегут играть с курсором, а совёнок сделает круг над окном.
              </p>
              <p className="text-slate-400 text-[11px]">
                Нажмите на снеговика, чтобы он бросил снежок в экран, или откройте
                снежинку в статусбаре справа внизу.
              </p>
            </div>
          </div>
        )}

        {/* Canvas2D Overlay (Snow, Garlands, Critters, Snowmen, Snowballs, Frost Splats) */}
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
          {/* Left: Start + Pinned Icons */}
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

          {/* Right: Windows 10 Status Bar (System Tray) */}
          <div className="flex items-center gap-0.5 text-xs text-slate-200">
            <button
              type="button"
              onClick={() => setTrayOpen((v) => !v)}
              aria-label="Скрытые значки"
              className="flex h-8 w-6 items-center justify-center rounded-sm text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>

            {/* Primary App Tray Icon in Status Bar */}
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

            {/* Volume Quick Toggle */}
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

            {/* Win10 Tray Clock */}
            <div className="flex flex-col items-end justify-center px-2 leading-tight font-mono-code text-[10px] text-slate-200 tabular-nums">
              <span>{formattedTime}</span>
              <span className="text-slate-400">{formattedDate}</span>
            </div>

            <div className="ml-1 h-full w-1.5 border-l border-white/15" />
          </div>
        </div>

        {/* Status Bar Tray Flyout Menu */}
        <TrayFlyout
          open={trayOpen}
          onClose={() => setTrayOpen(false)}
          settings={settings}
          onUpdate={onUpdate}
          onTriggerSnowball={() => {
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
