export type ThemeId =
  | 'frosty_midnight'
  | 'cozy_hearth'
  | 'aurora_borealis'
  | 'crisp_snowfall';

export type GarlandMode =
  | 'warm_amber'
  | 'classic_festive'
  | 'aurora_ice'
  | 'candy_cane'
  | 'twinkle_gold';

export type MonitorLayout = 'single' | 'dual' | 'triple';

export type SnowballFrequency = 'rare' | 'normal' | 'lively';

export type FpsCap = 30 | 60;

export interface ActiveCritters {
  fox: boolean;
  wolf: boolean;
  bunny: boolean;
  owl: boolean;
}

export interface AppSettings {
  enabled: boolean;
  themeId: ThemeId;
  snowDensity: number;
  windStrength: number;
  snowCapsOnIcons: boolean;
  garlandsEnabled: boolean;
  garlandMode: GarlandMode;
  garlandBrightness: number;
  crittersEnabled: boolean;
  activeCritters: ActiveCritters;
  critterPlayfulness: number;
  snowmenEnabled: boolean;
  snowballsEnabled: boolean;
  snowballFrequency: SnowballFrequency;
  soundEnabled: boolean;
  soundVolume: number;
  monitorLayout: MonitorLayout;
  fpsCap: FpsCap;
  lowCpuIdlePause: boolean;
  showDesktopWindow: boolean;
  customWallpaperUrl: string | null;
}

export interface SimulationStats {
  fps: number;
  activeParticles: number;
  activeSplats: number;
  estimatedCpuPercent: number;
}

export interface ThemeConfig {
  id: ThemeId;
  name: string;
  subtitle: string;
  wallpaperUrl: string;
  fallbackGradient: string;
  isLightBackdrop: boolean;
  snowColor: string;
  snowGlow: string;
  taskbarBg: string;
  taskbarBorder: string;
  scarfPrimary: string;
  scarfSecondary: string;
  accentHex: string;
  defaultGarlandMode: GarlandMode;
}

export interface GarlandPalette {
  id: GarlandMode;
  name: string;
  bulbs: string[];
  wireColor: string;
}

export interface RustSourceFile {
  path: string;
  title: string;
  summary: string;
  language: 'rust' | 'toml' | 'markdown';
  content: string;
}
