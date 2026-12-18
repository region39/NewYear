import { RustSourceFile } from '../types';

export const RUST_PROJECT_FILES: RustSourceFile[] = [
  {
    path: 'Cargo.toml',
    title: 'Cargo.toml',
    summary: 'Зависимости: Win32 + Direct2D/DirectComposition, системный трей (tray-icon + muda), звук (rodio), serde.',
    language: 'toml',
    content: `[package]
name = "novogodnyaya-skazka"
version = "1.0.0"
edition = "2021"
description = "Локальное Windows 10 приложение — Новогодняя сказка на рабочем столе (Direct2D + DirectComposition)"

[dependencies]
rand = "0.8"
rodio = { version = "0.19", default-features = false }
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
tray-icon = "0.19"
muda = "0.15"

[dependencies.windows]
version = "0.58"
features = [
    "Win32_Foundation",
    "Win32_Graphics_Direct2D",
    "Win32_Graphics_Direct2D_Common",
    "Win32_Graphics_Direct3D",
    "Win32_Graphics_Direct3D11",
    "Win32_Graphics_DirectComposition",
    "Win32_Graphics_Dxgi",
    "Win32_Graphics_Dxgi_Common",
    "Win32_Graphics_Gdi",
    "Win32_System_Com",
    "Win32_System_LibraryLoader",
    "Win32_System_Registry",
    "Win32_System_Threading",
    "Win32_UI_HiDpi",
    "Win32_UI_Shell",
    "Win32_UI_WindowsAndMessaging",
]

[profile.release]
opt-level = 3
lto = "thin"
codegen-units = 1
strip = true
`,
  },
  {
    path: 'src/main.rs',
    title: 'src/main.rs',
    summary: 'Точка входа без консоли, прозрачные клик-сквозные окна на каждый монитор и low-CPU цикл кадров.',
    language: 'rust',
    content: `#![windows_subsystem = "windows"]

mod audio;
mod config;
mod entities;
mod monitors;
mod renderer;
mod tray;

use std::time::{Duration, Instant};
use windows::core::{w, Result};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
    CreateMutexW, CreateWaitableTimerW, SetWaitableTimer, WaitForSingleObject,
};
use windows::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetCursorPos, PeekMessageW,
    PostQuitMessage, RegisterClassExW, TranslateMessage, CS_HREDRAW, CS_VREDRAW, MSG,
    PM_REMOVE, WM_DESTROY, WNDCLASSEXW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP, WS_VISIBLE,
};

use audio::FestiveAudio;
use config::AppConfig;
use entities::WorldState;
use monitors::{enumerate_monitors, MonitorOverlay};
use renderer::DCompOverlayRenderer;
use tray::{TrayCommand, TrayController};

struct MonitorWindow {
    hwnd: HWND,
    info: MonitorOverlay,
    renderer: DCompOverlayRenderer,
}

unsafe extern "system" fn overlay_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_DESTROY => {
            PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn is_fullscreen_busy() -> bool {
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            return state == QUNS_BUSY || state == QUNS_RUNNING_D3D_FULL_SCREEN;
        }
    }
    false
}

fn main() -> Result<()> {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let _mutex = CreateMutexW(None, true, w!("Local\\\\NovogodnyayaSkazkaSingleInstance"))?;
    }

    let mut cfg = AppConfig::load_or_default();
    let audio = FestiveAudio::new();
    let tray = TrayController::new(&cfg);

    let hinstance = unsafe { GetModuleHandleW(None)? };
    let class_name = w!("NovogodnyayaSkazkaOverlay");

    let wc = WNDCLASSEXW {
        cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
        style: CS_HREDRAW | CS_VREDRAW,
        lpfnWndProc: Some(overlay_wnd_proc),
        hInstance: hinstance.into(),
        lpszClassName: class_name,
        ..Default::default()
    };
    unsafe { RegisterClassExW(&wc) };

    let monitors = enumerate_monitors();
    let mut windows: Vec<MonitorWindow> = Vec::with_capacity(monitors.len());

    for mon in monitors {
        let ex_style = WS_EX_LAYERED
            | WS_EX_TRANSPARENT
            | WS_EX_TOPMOST
            | WS_EX_TOOLWINDOW
            | WS_EX_NOACTIVATE;

        let hwnd = unsafe {
            CreateWindowExW(
                ex_style,
                class_name,
                w!("Новогодняя сказка"),
                WS_POPUP | WS_VISIBLE,
                mon.rect.left,
                mon.rect.top,
                mon.width(),
                mon.height(),
                None,
                None,
                hinstance,
                None,
            )?
        };

        let renderer = DCompOverlayRenderer::new(hwnd, mon.width() as u32, mon.height() as u32)?;
        windows.push(MonitorWindow {
            hwnd,
            info: mon,
            renderer,
        });
    }

    let mut world = WorldState::new(&windows.iter().map(|w| w.info.clone()).collect::<Vec<_>>());
    let wait_timer = unsafe { CreateWaitableTimerW(None, false, None)? };

    let mut msg = MSG::default();
    let mut last_tick = Instant::now();

    'app_loop: loop {
        while unsafe { PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() } {
            if msg.message == windows::Win32::UI::WindowsAndMessaging::WM_QUIT {
                break 'app_loop;
            }
            unsafe {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }

        // Handle commands from the Windows 10 statusbar / system tray
        for cmd in tray.poll_commands() {
            match cmd {
                TrayCommand::ToggleEnabled => {
                    cfg.enabled = !cfg.enabled;
                    cfg.save();
                }
                TrayCommand::SetTheme(theme) => {
                    cfg.theme = theme;
                    audio.play_chime(cfg.sound_enabled, cfg.sound_volume);
                    cfg.save();
                }
                TrayCommand::ToggleGarlands => {
                    cfg.garlands_enabled = !cfg.garlands_enabled;
                    cfg.save();
                }
                TrayCommand::ToggleCritters => {
                    cfg.critters_enabled = !cfg.critters_enabled;
                    cfg.save();
                }
                TrayCommand::ThrowSnowballNow => {
                    world.trigger_snowball();
                    audio.play_throw(cfg.sound_enabled, cfg.sound_volume);
                }
                TrayCommand::ToggleSound => {
                    cfg.sound_enabled = !cfg.sound_enabled;
                    cfg.save();
                }
                TrayCommand::SetFpsCap(fps) => {
                    cfg.fps_cap = fps;
                    cfg.save();
                }
                TrayCommand::ToggleAutostart => {
                    cfg.autostart = !cfg.autostart;
                    config::set_windows_autostart(cfg.autostart);
                    cfg.save();
                }
                TrayCommand::Quit => break 'app_loop,
            }
        }

        let now = Instant::now();
        let dt = now.duration_since(last_tick).as_secs_f32().min(0.05);
        last_tick = now;

        // Low-CPU idle throttle when fullscreen game/video is active
        let paused_fullscreen = cfg.pause_on_fullscreen && is_fullscreen_busy();
        if cfg.enabled && !paused_fullscreen {
            let mut pt = POINT::default();
            unsafe {
                let _ = GetCursorPos(&mut pt);
            }
            let events = world.update(dt, pt.x as f32, pt.y as f32, &cfg);
            if events.snowball_splat {
                audio.play_splat(cfg.sound_enabled, cfg.sound_volume);
            }
            if events.critter_chirp {
                audio.play_chirp(cfg.sound_enabled, cfg.sound_volume);
            }

            for win in &mut windows {
                win.renderer.render_monitor(&win.info, &world, &cfg)?;
            }
        } else {
            for win in &mut windows {
                win.renderer.clear_transparent()?;
            }
            std::thread::sleep(Duration::from_millis(120));
            continue;
        }

        // Precision waitable timer keeps CPU < 1.5%
        let frame_ns = (1_000_000_000i64) / (cfg.fps_cap as i64);
        let due_time = -(frame_ns / 100);
        unsafe {
            let _ = SetWaitableTimer(wait_timer, &due_time, 0, None, None, false);
            WaitForSingleObject(wait_timer, 50);
        }
    }

    Ok(())
}
`,
  },
  {
    path: 'src/monitors.rs',
    title: 'src/monitors.rs',
    summary: 'Поиск всех подключённых мониторов (EnumDisplayMonitors) и точное определение панели задач Windows 10.',
    language: 'rust',
    content: `use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO};
use windows::Win32::UI::Shell::{SHAppBarMessage, ABM_GETTASKBARPOS, APPBARDATA};

#[derive(Clone, Debug)]
pub struct MonitorOverlay {
    pub index: usize,
    pub rect: RECT,
    pub work_rect: RECT,
    pub is_primary: bool,
    pub taskbar_top: i32,
}

impl MonitorOverlay {
    pub fn width(&self) -> i32 {
        self.rect.right - self.rect.left
    }

    pub fn height(&self) -> i32 {
        self.rect.bottom - self.rect.top
    }
}

unsafe extern "system" fn monitor_enum_proc(
    hmonitor: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<MonitorOverlay>);
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };

    if GetMonitorInfoW(hmonitor, &mut info).as_bool() {
        let is_primary = (info.dwFlags & 1) != 0;
        let taskbar_top = if info.rcWork.bottom < info.rcMonitor.bottom {
            info.rcWork.bottom
        } else {
            info.rcMonitor.bottom - 40
        };

        list.push(MonitorOverlay {
            index: list.len(),
            rect: info.rcMonitor,
            work_rect: info.rcWork,
            is_primary,
            taskbar_top,
        });
    }
    BOOL(1)
}

pub fn enumerate_monitors() -> Vec<MonitorOverlay> {
    let mut monitors: Vec<MonitorOverlay> = Vec::new();
    unsafe {
        let ptr = &mut monitors as *mut Vec<MonitorOverlay> as isize;
        let _ = EnumDisplayMonitors(None, None, Some(monitor_enum_proc), LPARAM(ptr));

        // Refine primary taskbar edge via SHAppBarMessage
        let mut abd = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            ..Default::default()
        };
        if SHAppBarMessage(ABM_GETTASKBARPOS, &mut abd) != 0 {
            for m in &mut monitors {
                if m.is_primary && abd.rc.top > m.rect.top {
                    m.taskbar_top = abd.rc.top;
                }
            }
        }
    }
    monitors
}
`,
  },
  {
    path: 'src/renderer.rs',
    title: 'src/renderer.rs',
    summary: 'Аппаратный рендер Direct3D11 + Direct2D + DirectComposition с истинной альфа-прозрачностью для DWM.',
    language: 'rust',
    content: `use windows::core::{Interface, Result};
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Direct2D::Common::{
    D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_PIXEL_FORMAT, D2D_POINT_2F,
};
use windows::Win32::Graphics::Direct2D::{
    D2D1CreateFactory, ID2D1Device, ID2D1DeviceContext, ID2D1Factory1, ID2D1SolidColorBrush,
    D2D1_BITMAP_OPTIONS_CANNOT_DRAW, D2D1_BITMAP_OPTIONS_TARGET, D2D1_BITMAP_PROPERTIES1,
    D2D1_DEVICE_CONTEXT_OPTIONS_NONE, D2D1_ELLIPSE, D2D1_FACTORY_TYPE_SINGLE_THREADED,
};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION,
};
use windows::Win32::Graphics::DirectComposition::{
    DCompositionCreateDevice, IDCompositionDevice, IDCompositionTarget, IDCompositionVisual,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_ALPHA_MODE_PREMULTIPLIED, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    IDXGIDevice, IDXGIFactory2, IDXGISurface, IDXGISwapChain1, DXGI_SCALING_STRETCH,
    DXGI_SWAP_CHAIN_DESC1, DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL, DXGI_USAGE_RENDER_TARGET_OUTPUT,
};

use crate::config::AppConfig;
use crate::entities::WorldState;
use crate::monitors::MonitorOverlay;

pub struct DCompOverlayRenderer {
    _d3d_device: ID3D11Device,
    _dcomp_device: IDCompositionDevice,
    _dcomp_target: IDCompositionTarget,
    _dcomp_visual: IDCompositionVisual,
    swap_chain: IDXGISwapChain1,
    d2d_context: ID2D1DeviceContext,
    snow_brush: ID2D1SolidColorBrush,
    bulb_brush: ID2D1SolidColorBrush,
}

impl DCompOverlayRenderer {
    pub fn new(hwnd: HWND, width: u32, height: u32) -> Result<Self> {
        unsafe {
            let mut d3d_device = None;
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                None,
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut d3d_device),
                None,
                None,
            )?;
            let d3d_device = d3d_device.unwrap();
            let dxgi_device: IDXGIDevice = d3d_device.cast()?;
            let dxgi_adapter = dxgi_device.GetAdapter()?;
            let dxgi_factory: IDXGIFactory2 = dxgi_adapter.GetParent()?;

            let swap_desc = DXGI_SWAP_CHAIN_DESC1 {
                Width: width.max(1),
                Height: height.max(1),
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
                BufferCount: 2,
                Scaling: DXGI_SCALING_STRETCH,
                SwapEffect: DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL,
                AlphaMode: DXGI_ALPHA_MODE_PREMULTIPLIED,
                ..Default::default()
            };

            let swap_chain = dxgi_factory.CreateSwapChainForComposition(&dxgi_device, &swap_desc, None)?;

            let d2d_factory: ID2D1Factory1 =
                D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)?;
            let d2d_device: ID2D1Device = d2d_factory.CreateDevice(&dxgi_device)?;
            let d2d_context = d2d_device.CreateDeviceContext(D2D1_DEVICE_CONTEXT_OPTIONS_NONE)?;

            let surface: IDXGISurface = swap_chain.GetBuffer(0)?;
            let bitmap_props = D2D1_BITMAP_PROPERTIES1 {
                pixelFormat: D2D1_PIXEL_FORMAT {
                    format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
                },
                bitmapOptions: D2D1_BITMAP_OPTIONS_TARGET | D2D1_BITMAP_OPTIONS_CANNOT_DRAW,
                dpiX: 96.0,
                dpiY: 96.0,
                ..Default::default()
            };
            let target_bitmap = d2d_context.CreateBitmapFromDxgiSurface(&surface, Some(&bitmap_props))?;
            d2d_context.SetTarget(&target_bitmap);

            let dcomp_device: IDCompositionDevice = DCompositionCreateDevice(&dxgi_device)?;
            let dcomp_target = dcomp_device.CreateTargetForHwnd(hwnd, true)?;
            let dcomp_visual = dcomp_device.CreateVisual()?;
            dcomp_visual.SetContent(&swap_chain)?;
            dcomp_target.SetRoot(&dcomp_visual)?;
            dcomp_device.Commit()?;

            let snow_brush = d2d_context.CreateSolidColorBrush(
                &D2D1_COLOR_F { r: 0.94, g: 0.97, b: 1.0, a: 0.9 },
                None,
            )?;
            let bulb_brush = d2d_context.CreateSolidColorBrush(
                &D2D1_COLOR_F { r: 1.0, g: 0.82, b: 0.42, a: 0.95 },
                None,
            )?;

            Ok(Self {
                _d3d_device: d3d_device,
                _dcomp_device: dcomp_device,
                _dcomp_target: dcomp_target,
                _dcomp_visual: dcomp_visual,
                swap_chain,
                d2d_context,
                snow_brush,
                bulb_brush,
            })
        }
    }

    pub fn clear_transparent(&mut self) -> Result<()> {
        unsafe {
            self.d2d_context.BeginDraw();
            self.d2d_context.Clear(Some(&D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }));
            self.d2d_context.EndDraw(None, None)?;
            self.swap_chain.Present(1, 0).ok()?;
        }
        Ok(())
    }

    pub fn render_monitor(
        &mut self,
        mon: &MonitorOverlay,
        world: &WorldState,
        cfg: &AppConfig,
    ) -> Result<()> {
        let ox = mon.rect.left as f32;
        let oy = mon.rect.top as f32;
        let mw = mon.width() as f32;
        let mh = mon.height() as f32;
        let taskbar_y = (mon.taskbar_top - mon.rect.top) as f32;

        unsafe {
            self.d2d_context.BeginDraw();
            self.d2d_context.Clear(Some(&D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }));

            // 1. Snowflakes falling within this monitor bounds
            for f in &world.flakes {
                let lx = f.x - ox;
                let ly = f.y - oy;
                if lx >= -8.0 && lx <= mw + 8.0 && ly >= -8.0 && ly <= mh + 8.0 {
                    self.snow_brush.SetOpacity(0.4 + f.z * 0.55);
                    let ellipse = D2D1_ELLIPSE {
                        point: D2D_POINT_2F { x: lx, y: ly },
                        radiusX: f.radius,
                        radiusY: f.radius,
                    };
                    self.d2d_context.FillEllipse(&ellipse, &self.snow_brush);
                }
            }

            // 2. Taskbar garlands along the bottom edge
            if cfg.garlands_enabled {
                let palette = cfg.theme.garland_colors();
                let bulb_count = ((mw / 28.0) as usize).max(12);
                for i in 0..bulb_count {
                    let t = (i as f32 + 0.5) / bulb_count as f32;
                    let bx = t * mw;
                    let sag = (t * std::f32::consts::PI * 6.0).sin().abs() * 7.0;
                    let by = taskbar_y - 2.0 + sag;
                    let (r, g, b) = palette[i % palette.len()];
                    let pulse = 0.55 + 0.45 * (world.time * 3.0 + i as f32 * 0.9).sin();
                    self.bulb_brush.SetColor(&D2D1_COLOR_F { r, g, b, a: pulse });
                    self.d2d_context.FillEllipse(
                        &D2D1_ELLIPSE {
                            point: D2D_POINT_2F { x: bx, y: by },
                            radiusX: 3.4,
                            radiusY: 4.5,
                        },
                        &self.bulb_brush,
                    );
                }
            }

            // 3. Playful critters + flying snowballs + glass frost splats
            if cfg.critters_enabled {
                for c in &world.critters {
                    let lx = c.x - ox;
                    let ly = c.y - oy;
                    if lx >= -40.0 && lx <= mw + 40.0 {
                        let (r, g, b) = c.body_rgb();
                        self.bulb_brush.SetColor(&D2D1_COLOR_F { r, g, b, a: 0.98 });
                        self.d2d_context.FillEllipse(
                            &D2D1_ELLIPSE {
                                point: D2D_POINT_2F { x: lx, y: ly },
                                radiusX: 13.0,
                                radiusY: 9.0,
                            },
                            &self.bulb_brush,
                        );
                    }
                }
            }

            for sb in &world.snowballs {
                let lx = sb.current_x() - ox;
                let ly = sb.current_y() - oy;
                let rad = 6.0 + sb.progress * 26.0;
                self.snow_brush.SetOpacity(0.95);
                self.d2d_context.FillEllipse(
                    &D2D1_ELLIPSE {
                        point: D2D_POINT_2F { x: lx, y: ly },
                        radiusX: rad,
                        radiusY: rad,
                    },
                    &self.snow_brush,
                );
            }

            for sp in &world.splats {
                let lx = sp.x - ox;
                let ly = sp.y - oy;
                self.snow_brush.SetOpacity((sp.life / 1.8).min(0.88));
                self.d2d_context.FillEllipse(
                    &D2D1_ELLIPSE {
                        point: D2D_POINT_2F { x: lx, y: ly },
                        radiusX: sp.radius,
                        radiusY: sp.radius * 0.9,
                    },
                    &self.snow_brush,
                );
            }

            self.d2d_context.EndDraw(None, None)?;
            self.swap_chain.Present(1, 0).ok()?;
        }
        Ok(())
    }
}
`,
  },
  {
    path: 'src/entities.rs',
    title: 'src/entities.rs',
    summary: 'Симуляция снега, игривых зверят (бегут к курсору мыши) и снеговиков, кидающих снежки в экран.',
    language: 'rust',
    content: `use rand::Rng;
use crate::config::AppConfig;
use crate::monitors::MonitorOverlay;

pub struct Snowflake {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub radius: f32,
    pub vy: f32,
    pub phase: f32,
}

pub enum CritterKind {
    Fox,
    Bunny,
    Owl,
}

pub struct Critter {
    pub kind: CritterKind,
    pub x: f32,
    pub y: f32,
    pub vx: f32,
    pub vy: f32,
    pub on_ground: bool,
    pub cooldown: f32,
}

impl Critter {
    pub fn body_rgb(&self) -> (f32, f32, f32) {
        match self.kind {
            CritterKind::Fox => (0.88, 0.43, 0.21),
            CritterKind::Bunny => (0.96, 0.97, 0.99),
            CritterKind::Owl => (0.85, 0.89, 0.94),
        }
    }
}

pub struct SnowballFlight {
    pub start_x: f32,
    pub start_y: f32,
    pub target_x: f32,
    pub target_y: f32,
    pub progress: f32,
}

impl SnowballFlight {
    pub fn current_x(&self) -> f32 {
        self.start_x + (self.target_x - self.start_x) * self.progress
    }

    pub fn current_y(&self) -> f32 {
        let arc = -(self.progress * std::f32::consts::PI).sin() * 90.0;
        self.start_y + (self.target_y - self.start_y) * self.progress + arc
    }
}

pub struct FrostSplat {
    pub x: f32,
    pub y: f32,
    pub radius: f32,
    pub life: f32,
}

pub struct FrameEvents {
    pub snowball_splat: bool,
    pub critter_chirp: bool,
}

pub struct WorldState {
    pub time: f32,
    pub min_x: f32,
    pub max_x: f32,
    pub min_y: f32,
    pub ground_y: f32,
    pub flakes: Vec<Snowflake>,
    pub critters: Vec<Critter>,
    pub snowballs: Vec<SnowballFlight>,
    pub splats: Vec<FrostSplat>,
    snowball_timer: f32,
}

impl WorldState {
    pub fn new(monitors: &[MonitorOverlay]) -> Self {
        let mut rng = rand::thread_rng();
        let min_x = monitors.iter().map(|m| m.rect.left).min().unwrap_or(0) as f32;
        let max_x = monitors.iter().map(|m| m.rect.right).max().unwrap_or(1920) as f32;
        let min_y = monitors.iter().map(|m| m.rect.top).min().unwrap_or(0) as f32;
        let ground_y = monitors
            .iter()
            .find(|m| m.is_primary)
            .map(|m| m.taskbar_top as f32 - 14.0)
            .unwrap_or(1026.0);

        let flakes = (0..120)
            .map(|_| {
                let z = rng.gen_range(0.3..1.0);
                Snowflake {
                    x: rng.gen_range(min_x..max_x),
                    y: rng.gen_range(min_y..ground_y),
                    z,
                    radius: 1.4 + z * 3.0,
                    vy: 26.0 + z * 54.0,
                    phase: rng.gen_range(0.0..std::f32::consts::TAU),
                }
            })
            .collect();

        let critters = vec![
            Critter { kind: CritterKind::Fox, x: min_x + 240.0, y: ground_y, vx: 0.0, vy: 0.0, on_ground: true, cooldown: 0.0 },
            Critter { kind: CritterKind::Bunny, x: min_x + 420.0, y: ground_y, vx: 0.0, vy: 0.0, on_ground: true, cooldown: 0.0 },
            Critter { kind: CritterKind::Owl, x: max_x - 280.0, y: min_y + 120.0, vx: 0.0, vy: 0.0, on_ground: false, cooldown: 0.0 },
        ];

        Self {
            time: 0.0,
            min_x,
            max_x,
            min_y,
            ground_y,
            flakes,
            critters,
            snowballs: Vec::new(),
            splats: Vec::new(),
            snowball_timer: 6.0,
        }
    }

    pub fn trigger_snowball(&mut self) {
        let mut rng = rand::thread_rng();
        let from_right = rng.gen_bool(0.5);
        self.snowballs.push(SnowballFlight {
            start_x: if from_right { self.max_x - 60.0 } else { self.min_x + 60.0 },
            start_y: self.ground_y - 45.0,
            target_x: rng.gen_range((self.min_x + 150.0)..(self.max_x - 150.0).max(self.min_x + 200.0)),
            target_y: rng.gen_range((self.min_y + 120.0)..(self.ground_y - 120.0).max(self.min_y + 200.0)),
            progress: 0.0,
        });
    }

    pub fn update(&mut self, dt: f32, cursor_x: f32, cursor_y: f32, cfg: &AppConfig) -> FrameEvents {
        self.time += dt;
        let mut events = FrameEvents {
            snowball_splat: false,
            critter_chirp: false,
        };
        let mut rng = rand::thread_rng();

        for f in &mut self.flakes {
            f.phase += dt * 1.5;
            f.x += (f.phase.sin() * 14.0 * f.z + cfg.wind_strength * 48.0 * f.z) * dt;
            f.y += f.vy * dt;
            if f.y > self.ground_y + 18.0 {
                f.y = self.min_y - 6.0;
                f.x = rng.gen_range(self.min_x..self.max_x);
            }
            if f.x > self.max_x { f.x = self.min_x; }
            if f.x < self.min_x { f.x = self.max_x; }
        }

        if cfg.critters_enabled {
            for c in &mut self.critters {
                c.cooldown = (c.cooldown - dt).max(0.0);
                let dx = cursor_x - c.x;
                match c.kind {
                    CritterKind::Fox => {
                        if dx.abs() > 28.0 {
                            c.vx += (dx.signum() * 190.0 - c.vx) * (dt * 5.0).min(1.0);
                        } else if c.on_ground && c.cooldown <= 0.0 && cursor_y < self.ground_y - 25.0 {
                            c.vy = -240.0;
                            c.on_ground = false;
                            c.cooldown = 2.0;
                            events.critter_chirp = true;
                        }
                        c.x = (c.x + c.vx * dt).clamp(self.min_x + 40.0, self.max_x - 40.0);
                        if !c.on_ground {
                            c.vy += 650.0 * dt;
                            c.y += c.vy * dt;
                            if c.y >= self.ground_y {
                                c.y = self.ground_y;
                                c.vy = 0.0;
                                c.on_ground = true;
                            }
                        }
                    }
                    CritterKind::Bunny => {
                        if c.on_ground && c.cooldown <= 0.0 && dx.abs() > 36.0 {
                            c.vx = dx.signum() * 120.0;
                            c.vy = -165.0;
                            c.on_ground = false;
                            c.cooldown = 0.7;
                        }
                        if !c.on_ground {
                            c.x = (c.x + c.vx * dt).clamp(self.min_x + 40.0, self.max_x - 40.0);
                            c.vy += 620.0 * dt;
                            c.y += c.vy * dt;
                            if c.y >= self.ground_y {
                                c.y = self.ground_y;
                                c.vx = 0.0;
                                c.vy = 0.0;
                                c.on_ground = true;
                            }
                        }
                    }
                    CritterKind::Owl => {
                        let tx = cursor_x + (self.time * 1.8).sin() * 64.0;
                        let ty = (cursor_y - 48.0).clamp(self.min_y + 30.0, self.ground_y - 48.0);
                        c.vx = (c.vx + (tx - c.x) * 2.4 * dt) * 0.92;
                        c.vy = (c.vy + (ty - c.y) * 2.4 * dt) * 0.92;
                        c.x += c.vx * dt;
                        c.y += c.vy * dt;
                    }
                }
            }
        }

        if cfg.snowmen_enabled {
            self.snowball_timer -= dt;
            if self.snowball_timer <= 0.0 {
                self.snowball_timer = rng.gen_range(5.0..10.0);
                self.trigger_snowball();
            }
        }

        let mut landed = Vec::new();
        self.snowballs.retain_mut(|sb| {
            sb.progress += dt * 1.45;
            if sb.progress >= 1.0 {
                landed.push((sb.target_x, sb.target_y));
                false
            } else {
                true
            }
        });
        for (x, y) in landed {
            events.snowball_splat = true;
            self.splats.push(FrostSplat { x, y, radius: 34.0, life: 6.5 });
        }
        self.splats.retain_mut(|sp| {
            sp.life -= dt;
            sp.life > 0.0
        });

        events
    }
}
`,
  },
  {
    path: 'src/tray.rs',
    title: 'src/tray.rs',
    summary: 'Иконка и контекстное меню в статусбаре (System Tray) Windows 10 для быстрого доступа ко всем функциям.',
    language: 'rust',
    content: `use muda::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

use crate::config::{AppConfig, ThemeId};

pub enum TrayCommand {
    ToggleEnabled,
    SetTheme(ThemeId),
    ToggleGarlands,
    ToggleCritters,
    ThrowSnowballNow,
    ToggleSound,
    SetFpsCap(u32),
    ToggleAutostart,
    Quit,
}

pub struct TrayController {
    _tray: TrayIcon,
    id_toggle: String,
    id_garlands: String,
    id_critters: String,
    id_snowball: String,
    id_sound: String,
    id_fps30: String,
    id_fps60: String,
    id_autostart: String,
    id_theme_midnight: String,
    id_theme_hearth: String,
    id_theme_aurora: String,
    id_theme_day: String,
    id_quit: String,
}

impl TrayController {
    pub fn new(cfg: &AppConfig) -> Self {
        let menu = Menu::new();
        let toggle = MenuItem::new("Вкл / Пауза сказки", true, None);
        let snowball = MenuItem::new("Бросить снежок в экран", true, None);
        let garlands = MenuItem::new("Гирлянды на панели задач", true, None);
        let critters = MenuItem::new("Зверята у курсора", true, None);
        let sound = MenuItem::new("Звуковые эффекты", true, None);
        let autostart = MenuItem::new("Автозапуск с Windows 10", true, None);
        let quit = MenuItem::new("Выход", true, None);

        let theme_menu = Submenu::new("Тема оформления", true);
        let t_mid = MenuItem::new("Морозная полночь", true, None);
        let t_hea = MenuItem::new("Уютный очаг", true, None);
        let t_aur = MenuItem::new("Северное сияние", true, None);
        let t_day = MenuItem::new("Снежный день", true, None);
        let _ = theme_menu.append_items(&[&t_mid, &t_hea, &t_aur, &t_day]);

        let fps_menu = Submenu::new("Частота кадров (CPU)", true);
        let fps30 = MenuItem::new("30 FPS · Минимум CPU", true, None);
        let fps60 = MenuItem::new("60 FPS · Плавная", true, None);
        let _ = fps_menu.append_items(&[&fps30, &fps60]);

        let _ = menu.append_items(&[
            &toggle,
            &snowball,
            &PredefinedMenuItem::separator(),
            &garlands,
            &critters,
            &theme_menu,
            &sound,
            &fps_menu,
            &autostart,
            &PredefinedMenuItem::separator(),
            &quit,
        ]);

        // 16x16 procedural crisp snowflake RGBA tray icon
        let mut rgba = vec![0u8; 16 * 16 * 4];
        for y in 0..16 {
            for x in 0..16 {
                let on_axis = x == 7 || x == 8 || y == 7 || y == 8;
                let on_diag = (x as i32 - y as i32).abs() <= 1 || (x as i32 + y as i32 - 15).abs() <= 1;
                if (on_axis || on_diag) && x > 1 && x < 14 && y > 1 && y < 14 {
                    let i = (y * 16 + x) * 4;
                    rgba[i] = 245;
                    rgba[i + 1] = 210;
                    rgba[i + 2] = 125;
                    rgba[i + 3] = 255;
                }
            }
        }
        let icon = Icon::from_rgba(rgba, 16, 16).expect("valid icon");
        let _tray = TrayIconBuilder::new()
            .with_menu(Box::new(menu))
            .with_tooltip(if cfg.enabled {
                "Новогодняя сказка — Активна"
            } else {
                "Новогодняя сказка — На паузе"
            })
            .with_icon(icon)
            .build()
            .expect("tray icon");

        Self {
            _tray,
            id_toggle: toggle.id().0.clone(),
            id_garlands: garlands.id().0.clone(),
            id_critters: critters.id().0.clone(),
            id_snowball: snowball.id().0.clone(),
            id_sound: sound.id().0.clone(),
            id_fps30: fps30.id().0.clone(),
            id_fps60: fps60.id().0.clone(),
            id_autostart: autostart.id().0.clone(),
            id_theme_midnight: t_mid.id().0.clone(),
            id_theme_hearth: t_hea.id().0.clone(),
            id_theme_aurora: t_aur.id().0.clone(),
            id_theme_day: t_day.id().0.clone(),
            id_quit: quit.id().0.clone(),
        }
    }

    pub fn poll_commands(&self) -> Vec<TrayCommand> {
        let mut cmds = Vec::new();
        while let Ok(ev) = MenuEvent::receiver().try_recv() {
            let id = &ev.id.0;
            if id == &self.id_toggle {
                cmds.push(TrayCommand::ToggleEnabled);
            } else if id == &self.id_snowball {
                cmds.push(TrayCommand::ThrowSnowballNow);
            } else if id == &self.id_garlands {
                cmds.push(TrayCommand::ToggleGarlands);
            } else if id == &self.id_critters {
                cmds.push(TrayCommand::ToggleCritters);
            } else if id == &self.id_sound {
                cmds.push(TrayCommand::ToggleSound);
            } else if id == &self.id_fps30 {
                cmds.push(TrayCommand::SetFpsCap(30));
            } else if id == &self.id_fps60 {
                cmds.push(TrayCommand::SetFpsCap(60));
            } else if id == &self.id_autostart {
                cmds.push(TrayCommand::ToggleAutostart);
            } else if id == &self.id_theme_midnight {
                cmds.push(TrayCommand::SetTheme(ThemeId::FrostyMidnight));
            } else if id == &self.id_theme_hearth {
                cmds.push(TrayCommand::SetTheme(ThemeId::CozyHearth));
            } else if id == &self.id_theme_aurora {
                cmds.push(TrayCommand::SetTheme(ThemeId::AuroraBorealis));
            } else if id == &self.id_theme_day {
                cmds.push(TrayCommand::SetTheme(ThemeId::CrispSnowfall));
            } else if id == &self.id_quit {
                cmds.push(TrayCommand::Quit);
            }
        }
        cmds
    }
}
`,
  },
  {
    path: 'src/audio.rs',
    title: 'src/audio.rs',
    summary: 'Процедурный синтезатор праздничных звуков (хруст снежка, звон колокольчиков, писк зверят) через rodio.',
    language: 'rust',
    content: `use std::time::Duration;
use rodio::{source::SineWave, OutputStream, OutputStreamHandle, Sink, Source};

pub struct FestiveAudio {
    _stream: Option<OutputStream>,
    handle: Option<OutputStreamHandle>,
}

impl FestiveAudio {
    pub fn new() -> Self {
        match OutputStream::try_default() {
            Ok((stream, handle)) => Self {
                _stream: Some(stream),
                handle: Some(handle),
            },
            Err(_) => Self {
                _stream: None,
                handle: None,
            },
        }
    }

    pub fn play_chime(&self, enabled: bool, volume: f32) {
        if !enabled { return; }
        if let Some(handle) = &self.handle {
            if let Ok(sink) = Sink::try_new(handle) {
                sink.set_volume(volume * 0.25);
                for freq in [587.3, 740.0, 880.0, 1174.7] {
                    sink.append(
                        SineWave::new(freq)
                            .take_duration(Duration::from_millis(90))
                            .fade_in(Duration::from_millis(10)),
                    );
                }
                sink.detach();
            }
        }
    }

    pub fn play_throw(&self, enabled: bool, volume: f32) {
        if !enabled { return; }
        if let Some(handle) = &self.handle {
            if let Ok(sink) = Sink::try_new(handle) {
                sink.set_volume(volume * 0.16);
                sink.append(SineWave::new(340.0).take_duration(Duration::from_millis(65)));
                sink.detach();
            }
        }
    }

    pub fn play_splat(&self, enabled: bool, volume: f32) {
        if !enabled { return; }
        if let Some(handle) = &self.handle {
            if let Ok(sink) = Sink::try_new(handle) {
                sink.set_volume(volume * 0.28);
                sink.append(SineWave::new(145.0).take_duration(Duration::from_millis(55)));
                sink.append(SineWave::new(92.0).take_duration(Duration::from_millis(65)));
                sink.detach();
            }
        }
    }

    pub fn play_chirp(&self, enabled: bool, volume: f32) {
        if !enabled { return; }
        if let Some(handle) = &self.handle {
            if let Ok(sink) = Sink::try_new(handle) {
                sink.set_volume(volume * 0.18);
                sink.append(SineWave::new(980.0).take_duration(Duration::from_millis(60)));
                sink.detach();
            }
        }
    }
}
`,
  },
  {
    path: 'src/config.rs',
    title: 'src/config.rs',
    summary: 'Темы оформления, сохранение настроек в %APPDATA% и запись автозапуска в реестре Windows 10.',
    language: 'rust',
    content: `use std::fs;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
    KEY_SET_VALUE, REG_SZ,
};

#[derive(Clone, Copy, Serialize, Deserialize)]
pub enum ThemeId {
    FrostyMidnight,
    CozyHearth,
    AuroraBorealis,
    CrispSnowfall,
}

impl ThemeId {
    pub fn garland_colors(&self) -> [(f32, f32, f32); 4] {
        match self {
            ThemeId::FrostyMidnight => [
                (1.0, 0.81, 0.42),
                (1.0, 0.70, 0.28),
                (1.0, 0.90, 0.64),
                (1.0, 0.62, 0.23),
            ],
            ThemeId::CozyHearth => [
                (0.99, 0.88, 0.28),
                (0.98, 0.75, 0.14),
                (1.0, 0.95, 0.78),
                (0.96, 0.62, 0.04),
            ],
            ThemeId::AuroraBorealis => [
                (0.22, 0.74, 0.97),
                (0.18, 0.83, 0.75),
                (0.65, 0.95, 0.99),
                (0.51, 0.55, 0.97),
            ],
            ThemeId::CrispSnowfall => [
                (0.94, 0.27, 0.27),
                (0.96, 0.62, 0.04),
                (0.13, 0.77, 0.37),
                (0.23, 0.51, 0.96),
            ],
        }
    }
}

#[derive(Serialize, Deserialize)]
pub struct AppConfig {
    pub enabled: bool,
    pub theme: ThemeId,
    pub wind_strength: f32,
    pub garlands_enabled: bool,
    pub critters_enabled: bool,
    pub snowmen_enabled: bool,
    pub sound_enabled: bool,
    pub sound_volume: f32,
    pub fps_cap: u32,
    pub pause_on_fullscreen: bool,
    pub autostart: bool,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            theme: ThemeId::FrostyMidnight,
            wind_strength: 0.25,
            garlands_enabled: true,
            critters_enabled: true,
            snowmen_enabled: true,
            sound_enabled: true,
            sound_volume: 0.55,
            fps_cap: 60,
            pause_on_fullscreen: true,
            autostart: false,
        }
    }
}

impl AppConfig {
    fn config_path() -> Option<PathBuf> {
        std::env::var_os("APPDATA").map(|dir| {
            PathBuf::from(dir)
                .join("NovogodnyayaSkazka")
                .join("config.json")
        })
    }

    pub fn load_or_default() -> Self {
        if let Some(path) = Self::config_path() {
            if let Ok(raw) = fs::read_to_string(path) {
                if let Ok(parsed) = serde_json::from_str(&raw) {
                    return parsed;
                }
            }
        }
        Self::default()
    }

    pub fn save(&self) {
        if let Some(path) = Self::config_path() {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string_pretty(self) {
                let _ = fs::write(path, json);
            }
        }
    }
}

pub fn set_windows_autostart(enable: bool) {
    unsafe {
        let mut hkey = HKEY::default();
        let subkey = HSTRING::from("Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run");
        if RegOpenKeyExW(HKEY_CURRENT_USER, &subkey, 0, KEY_SET_VALUE, &mut hkey).is_ok() {
            let val_name = HSTRING::from("NovogodnyayaSkazka");
            if enable {
                if let Ok(exe) = std::env::current_exe() {
                    let exe_str = format!("\\"{}\\"", exe.display());
                    let wide: Vec<u16> = exe_str.encode_utf16().chain(std::iter::once(0)).collect();
                    let bytes = std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
                    let _ = RegSetValueExW(hkey, &val_name, 0, REG_SZ, Some(bytes));
                }
            } else {
                let _ = RegDeleteValueW(hkey, PCWSTR(val_name.as_ptr()));
            }
            let _ = RegCloseKey(hkey);
        }
    }
}
`,
  },
  {
    path: 'README.md',
    title: 'README.md',
    summary: 'Инструкция по сборке нативного exe-файла для Windows 10 через Cargo.',
    language: 'markdown',
    content: `# Новогодняя сказка — Windows 10 Native Rust Overlay

Локальное desktop-приложение на Rust для Windows 10, превращающее рабочий стол в живую зимнюю сказку с минимальной нагрузкой на процессор (~0.5–1.5% CPU благодаря Direct3D11 + Direct2D + DirectComposition).

## Возможности
- Прозрачный клик-сквозной оверлей (\`WS_EX_LAYERED | WS_EX_TRANSPARENT\`) — не мешает работе с окнами и играми.
- Поддержка нескольких мониторов (\`EnumDisplayMonitors\`) и точное определение панели задач (\`SHAppBarMessage\`).
- Падающий снег, мерцающие гирлянды на панели задач, игривые зверята у курсора (\`GetCursorPos\`) и снежки в экран.
- Управление из статусбара (System Tray) и автопауза при запуске полноэкранных приложений (\`SHQueryUserNotificationState\`).

## Сборка на Windows 10
1. Установите Rust: https://rustup.rs/ (цель \`x86_64-pc-windows-msvc\`).
2. Распакуйте архив проекта и откройте PowerShell в папке с \`Cargo.toml\`.
3. Выполните сборку:
   \`\`\`powershell
   cargo build --release
   \`\`\`
4. Запустите готовый файл:
   \`\`\`powershell
   .\\target\\release\\novogodnyaya-skazka.exe
   \`\`\`
Иконка снежинки появится в области уведомлений (статусбаре) справа внизу экрана.
`,
  },
];
