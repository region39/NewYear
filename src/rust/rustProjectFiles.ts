import { RustSourceFile } from '../types';

export const RUST_PROJECT_FILES: RustSourceFile[] = [
  {
    path: 'Cargo.toml',
    title: 'Cargo.toml',
    summary: 'Зависимости: Win32 + Direct2D/DirectComposition, DwmApi (поиск открытых окон Windows 10), системный трей, звук (rodio).',
    language: 'toml',
    content: `[package]
name = "novogodnyaya-skazka"
version = "1.0.0"
edition = "2021"
description = "Локальное Windows 10 приложение — Новогодняя сказка на существующем рабочем столе (Direct2D + DirectComposition)"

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
    "Win32_Graphics_Dwm",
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
    summary: 'Прозрачный клик-сквозной оверлей поверх существующего экрана Windows 10, считывание положения мыши и открытых окон.',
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
use monitors::{enumerate_monitors, enumerate_visible_window_tops, MonitorOverlay};
use renderer::DCompOverlayRenderer;
use tray::{TrayCommand, TrayController};

struct MonitorWindow {
    _hwnd: HWND,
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
    let mut overlay_hwnds: Vec<HWND> = Vec::with_capacity(monitors.len());

    for mon in monitors {
        // WS_EX_LAYERED | WS_EX_TRANSPARENT: clicks pass right through to the existing Win10 desktop & apps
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
        overlay_hwnds.push(hwnd);
        windows.push(MonitorWindow {
            _hwnd: hwnd,
            info: mon,
            renderer,
        });
    }

    let monitor_infos: Vec<MonitorOverlay> = windows.iter().map(|w| w.info.clone()).collect();
    let mut world = WorldState::new(&monitor_infos);
    let wait_timer = unsafe { CreateWaitableTimerW(None, false, None)? };

    let mut msg = MSG::default();
    let mut last_tick = Instant::now();
    let mut last_window_scan = Instant::now() - Duration::from_secs(1);
    let mut prev_cursor = POINT::default();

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
                TrayCommand::ToggleSnowmen => {
                    cfg.snowmen_enabled = !cfg.snowmen_enabled;
                    if !cfg.snowmen_enabled {
                        world.clear_snowballs();
                    }
                    cfg.save();
                }
                TrayCommand::ToggleSnowballs => {
                    cfg.snowballs_enabled = !cfg.snowballs_enabled;
                    if !cfg.snowballs_enabled {
                        world.clear_snowballs();
                    }
                    cfg.save();
                }
                TrayCommand::ThrowSnowballNow => {
                    if cfg.snowmen_enabled && cfg.snowballs_enabled {
                        world.trigger_snowball();
                        audio.play_throw(cfg.sound_enabled, cfg.sound_volume);
                    }
                }
                TrayCommand::ClearDrifts => {
                    world.clear_drifts();
                    audio.play_chime(cfg.sound_enabled, cfg.sound_volume);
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

        // Rescan existing Windows 10 open windows ~4 times/sec so snow accumulates on their titlebars
        if cfg.snow_accumulation && now.duration_since(last_window_scan) >= Duration::from_millis(250) {
            last_window_scan = now;
            let win_tops = enumerate_visible_window_tops(&overlay_hwnds);
            world.sync_window_surfaces(&win_tops);
        }

        let paused_fullscreen = cfg.pause_on_fullscreen && is_fullscreen_busy();
        if cfg.enabled && !paused_fullscreen {
            let mut pt = POINT::default();
            unsafe {
                let _ = GetCursorPos(&mut pt);
            }
            let vx = (pt.x - prev_cursor.x) as f32;
            let vy = (pt.y - prev_cursor.y) as f32;
            prev_cursor = pt;

            let events = world.update(dt, pt.x as f32, pt.y as f32, vx, vy, &cfg);
            if events.snowball_splat {
                audio.play_splat(cfg.sound_enabled, cfg.sound_volume);
            }
            if events.critter_chirp {
                audio.play_chirp(cfg.sound_enabled, cfg.sound_volume);
            }
            if events.crow_caw {
                audio.play_caw(cfg.sound_enabled, cfg.sound_volume);
            }
            if events.cheese_eat {
                audio.play_chime(cfg.sound_enabled, cfg.sound_volume);
            }
            if events.wolf_howl {
                audio.play_howl(cfg.sound_enabled, cfg.sound_volume);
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
    summary: 'Поиск мониторов, панели задач и верхних границ открытых окон Windows 10 (DwmGetWindowAttribute) для накопления сугробов.',
    language: 'rust',
    content: `use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO};
use windows::Win32::UI::Shell::{SHAppBarMessage, ABM_GETTASKBARPOS, APPBARDATA};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowLongW, GetWindowRect, IsIconic, IsWindowVisible, GWL_EXSTYLE,
    WS_EX_TOOLWINDOW,
};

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

#[derive(Clone, Debug)]
pub struct WindowTopEdge {
    pub id: isize,
    pub left: f32,
    pub top: f32,
    pub width: f32,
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

struct WindowScanCtx<'a> {
    exclude: &'a [HWND],
    found: Vec<WindowTopEdge>,
}

unsafe extern "system" fn window_enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam.0 as *mut WindowScanCtx);
    if ctx.exclude.contains(&hwnd) {
        return BOOL(1);
    }
    if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
        return BOOL(1);
    }

    let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
    if (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
        return BOOL(1);
    }

    let mut cloaked: u32 = 0;
    let _ = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED,
        &mut cloaked as *mut u32 as *mut _,
        std::mem::size_of::<u32>() as u32,
    );
    if cloaked != 0 {
        return BOOL(1);
    }

    let mut rect = RECT::default();
    let got_bounds = DwmGetWindowAttribute(
        hwnd,
        DWMWA_EXTENDED_FRAME_BOUNDS,
        &mut rect as *mut RECT as *mut _,
        std::mem::size_of::<RECT>() as u32,
    )
    .is_ok()
        || GetWindowRect(hwnd, &mut rect).is_ok();

    if got_bounds {
        let width = (rect.right - rect.left) as f32;
        let height = (rect.bottom - rect.top) as f32;
        if width >= 140.0 && height >= 80.0 && rect.top > 12 {
            ctx.found.push(WindowTopEdge {
                id: hwnd.0 as isize,
                left: rect.left as f32,
                top: rect.top as f32,
                width,
            });
        }
    }

    BOOL(1)
}

pub fn enumerate_visible_window_tops(exclude: &[HWND]) -> Vec<WindowTopEdge> {
    let mut ctx = WindowScanCtx {
        exclude,
        found: Vec::with_capacity(16),
    };
    unsafe {
        let ptr = &mut ctx as *mut WindowScanCtx as isize;
        let _ = EnumWindows(Some(window_enum_proc), LPARAM(ptr));
    }
    ctx.found.truncate(8);
    ctx.found
}
`,
  },
  {
    path: 'src/renderer.rs',
    title: 'src/renderer.rs',
    summary: 'Аппаратный рендер Direct3D11 + Direct2D + DirectComposition: естественные снежинки, неравномерные сугробы на окнах, гирлянды и зверята.',
    language: 'rust',
    content: `use windows::core::{Interface, Result};
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Direct2D::Common::{
    D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_FIGURE_BEGIN_FILLED, D2D1_FIGURE_END_CLOSED,
    D2D1_PIXEL_FORMAT, D2D_POINT_2F,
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
use crate::entities::{CritterKind, FablePhase, SnowDriftSurface, Snowman, WbSceneMode, WorldState};
use crate::monitors::MonitorOverlay;

pub struct DCompOverlayRenderer {
    _d3d_device: ID3D11Device,
    _dcomp_device: IDCompositionDevice,
    _dcomp_target: IDCompositionTarget,
    _dcomp_visual: IDCompositionVisual,
    swap_chain: IDXGISwapChain1,
    d2d_factory: ID2D1Factory1,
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
                &D2D1_COLOR_F { r: 0.94, g: 0.97, b: 1.0, a: 0.92 },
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
                d2d_factory,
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

    unsafe fn draw_drift_surface(
        &self,
        surf: &SnowDriftSurface,
        ox: f32,
        oy: f32,
        mw: f32,
    ) -> Result<()> {
        if surf.bins.len() < 2 || surf.left + surf.width < ox || surf.left > ox + mw {
            return Ok(());
        }
        let geometry = self.d2d_factory.CreatePathGeometry()?;
        let sink = geometry.Open()?;
        let base_y = surf.top - oy + 1.0;
        let start_x = surf.left - ox;
        sink.BeginFigure(D2D_POINT_2F { x: start_x, y: base_y }, D2D1_FIGURE_BEGIN_FILLED);

        for (i, h) in surf.bins.iter().enumerate() {
            let px = start_x + (i as f32 + 0.5) * surf.bin_size;
            let py = base_y - *h;
            sink.AddLine(D2D_POINT_2F { x: px, y: py });
        }

        sink.AddLine(D2D_POINT_2F { x: start_x + surf.width, y: base_y });
        sink.EndFigure(D2D1_FIGURE_END_CLOSED);
        sink.Close()?;

        self.snow_brush.SetOpacity(0.92);
        self.d2d_context.FillGeometry(&geometry, &self.snow_brush, None);
        Ok(())
    }

    unsafe fn draw_red_star_topper(&self, cx: f32, cy: f32, time: f32) -> Result<()> {
        let pulse = 0.72 + 0.28 * (time * 3.1).sin();
        self.bulb_brush.SetColor(&D2D1_COLOR_F {
            r: 0.96,
            g: 0.16,
            b: 0.16,
            a: 0.34 * pulse,
        });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: cx, y: cy },
                radiusX: 20.0,
                radiusY: 20.0,
            },
            &self.bulb_brush,
        );

        let geometry = self.d2d_factory.CreatePathGeometry()?;
        let sink = geometry.Open()?;
        let outer_r = 12.5;
        let inner_r = 5.2;
        for i in 0..10 {
            let angle = -std::f32::consts::FRAC_PI_2 + (i as f32) * (std::f32::consts::PI / 5.0);
            let r = if i % 2 == 0 { outer_r } else { inner_r };
            let pt = D2D_POINT_2F {
                x: cx + angle.cos() * r,
                y: cy + angle.sin() * r,
            };
            if i == 0 {
                sink.BeginFigure(pt, D2D1_FIGURE_BEGIN_FILLED);
            } else {
                sink.AddLine(pt);
            }
        }
        sink.EndFigure(D2D1_FIGURE_END_CLOSED);
        sink.Close()?;

        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.93, g: 0.14, b: 0.14, a: 0.99 });
        self.d2d_context.FillGeometry(&geometry, &self.bulb_brush, None);
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.99, g: 0.85, b: 0.45, a: 0.85 });
        self.d2d_context.DrawGeometry(&geometry, &self.bulb_brush, 1.1, None);
        Ok(())
    }

    unsafe fn fill_poly(
        &self,
        origin_x: f32,
        origin_y: f32,
        dir: f32,
        pts: &[(f32, f32)],
        r: f32,
        g: f32,
        b: f32,
        a: f32,
    ) -> Result<()> {
        if pts.len() < 3 {
            return Ok(());
        }
        let geometry = self.d2d_factory.CreatePathGeometry()?;
        let sink = geometry.Open()?;
        for (i, &(px, py)) in pts.iter().enumerate() {
            let pt = D2D_POINT_2F {
                x: origin_x + px * dir,
                y: origin_y + py,
            };
            if i == 0 {
                sink.BeginFigure(pt, D2D1_FIGURE_BEGIN_FILLED);
            } else {
                sink.AddLine(pt);
            }
        }
        sink.EndFigure(D2D1_FIGURE_END_CLOSED);
        sink.Close()?;
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r, g, b, a });
        self.d2d_context.FillGeometry(&geometry, &self.bulb_brush, None);
        Ok(())
    }

    unsafe fn draw_crow_d2d(
        &self,
        cx: f32,
        cy: f32,
        dir: f32,
        flying: bool,
        wing_phase: f32,
        has_cheese: bool,
        beak_open: bool,
    ) -> Result<()> {
        let flap = if flying { wing_phase.sin() * 12.0 } else { 0.0 };
        let _ = self.fill_poly(
            cx,
            cy,
            dir,
            &[(-8.0, 1.0), (-24.0, 7.5), (-22.0, 2.5), (-23.0, -1.5)],
            0.03,
            0.05,
            0.09,
            0.98,
        );
        if !flying {
            self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.24, g: 0.30, b: 0.38, a: 1.0 });
            self.d2d_context.DrawLine(
                D2D_POINT_2F { x: cx - 2.0 * dir, y: cy + 6.0 },
                D2D_POINT_2F { x: cx - 3.0 * dir, y: cy + 14.0 },
                &self.bulb_brush,
                1.8,
                None,
            );
            self.d2d_context.DrawLine(
                D2D_POINT_2F { x: cx + 3.0 * dir, y: cy + 6.0 },
                D2D_POINT_2F { x: cx + 2.0 * dir, y: cy + 14.0 },
                &self.bulb_brush,
                1.8,
                None,
            );
        }
        // Ash mantle + glossy dark chest
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.28, g: 0.34, b: 0.43, a: 0.98 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: cx - 1.5 * dir, y: cy },
                radiusX: 10.5,
                radiusY: 6.5,
            },
            &self.bulb_brush,
        );
        let wing_pts = if flying {
            [(-4.0, -1.0), (-11.0, -16.0 + flap), (2.0, -14.0 + flap * 0.7), (8.0, -2.0)]
        } else {
            [(-10.0, 2.0), (-2.0, -4.0), (7.0, 1.0), (-2.0, 5.5)]
        };
        let _ = self.fill_poly(cx, cy, dir, &wing_pts, 0.06, 0.09, 0.14, 0.98);
        // Head + beak
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.06, g: 0.09, b: 0.15, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: cx + 7.5 * dir, y: cy - 5.5 },
                radiusX: 5.2,
                radiusY: 4.8,
            },
            &self.bulb_brush,
        );
        let open_dy = if beak_open { 2.5 } else { 0.4 };
        let _ = self.fill_poly(
            cx,
            cy,
            dir,
            &[(11.0, -7.2), (19.0, -5.0 - open_dy * 0.4), (11.0, -3.5)],
            0.22,
            0.27,
            0.35,
            1.0,
        );
        if has_cheese {
            let _ = self.fill_poly(
                cx,
                cy,
                dir,
                &[(14.0, -6.5), (22.0, -2.5), (15.5, 2.0)],
                0.98,
                0.80,
                0.08,
                1.0,
            );
        }
        self.snow_brush.SetOpacity(0.95);
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: cx + 9.2 * dir, y: cy - 6.6 },
                radiusX: 1.1,
                radiusY: 1.1,
            },
            &self.snow_brush,
        );
        Ok(())
    }

    unsafe fn draw_wolf_d2d(
        &self,
        wx: f32,
        wy: f32,
        dir: f32,
        phase: f32,
        moving: bool,
        howl: bool,
    ) -> Result<()> {
        let stride = if moving { phase.sin() * 5.0 } else { 0.0 };
        let wag = (phase * 1.4).sin() * 3.5;
        // Bushy wolf tail + black tip
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(-16.0, -4.0), (-30.0, -7.0 + wag), (-33.0, -2.0 + wag), (-22.0, 4.0)],
            0.40,
            0.46,
            0.53,
            0.98,
        );
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(-27.0, -6.0 + wag), (-34.0, -3.5 + wag), (-30.0, 1.0 + wag)],
            0.14,
            0.18,
            0.24,
            0.98,
        );
        // Striding legs
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(-15.0, 2.0), (-19.0 + stride, 15.0), (-13.0 + stride, 15.0), (-9.0, 4.0)],
            0.35,
            0.40,
            0.48,
            0.98,
        );
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(9.0, 2.0), (11.0 - stride, 15.0), (16.0 - stride, 15.0), (15.0, 2.0)],
            0.46,
            0.52,
            0.60,
            0.98,
        );
        // Thick-furred torso + silver chest ruff
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(-18.0, 1.0), (-12.0, -9.0), (12.0, -10.5), (17.0, -3.0), (11.0, 6.0), (-14.0, 5.5)],
            0.43,
            0.49,
            0.57,
            0.99,
        );
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(7.0, -8.0), (17.5, -2.0), (12.0, 6.0), (3.0, 5.0)],
            0.84,
            0.88,
            0.93,
            0.96,
        );
        // Cozy red festive scarf
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(6.0, -10.0), (16.0, -8.5), (15.0, -4.0), (5.0, -5.5)],
            0.86,
            0.18,
            0.22,
            0.98,
        );
        // Sculpted wolf head (tilts upward when howling)
        let hy = if howl { -18.5 } else { -12.0 };
        let snout_y = if howl { -25.0 } else { -10.5 };
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(10.0, hy + 5.0), (13.0, hy - 7.0), (22.0, hy - 6.0), (30.5, snout_y), (22.0, hy + 3.5)],
            0.45,
            0.51,
            0.59,
            0.99,
        );
        // Pointed wolf ears
        let _ = self.fill_poly(
            wx,
            wy,
            dir,
            &[(12.0, hy - 6.0), (11.0, hy - 15.5), (17.5, hy - 7.5)],
            0.24,
            0.29,
            0.36,
            1.0,
        );
        // Amber eye & black nose
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.98, g: 0.75, b: 0.14, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: wx + 20.0 * dir, y: wy + hy - 2.0 },
                radiusX: 1.7,
                radiusY: 1.4,
            },
            &self.bulb_brush,
        );
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.05, g: 0.07, b: 0.10, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: wx + 30.0 * dir, y: wy + snout_y },
                radiusX: 2.0,
                radiusY: 1.7,
            },
            &self.bulb_brush,
        );
        Ok(())
    }

    unsafe fn draw_fox_d2d(
        &self,
        fx: f32,
        fy: f32,
        dir: f32,
        phase: f32,
        moving: bool,
        sitting: bool,
        looking_up: bool,
    ) -> Result<()> {
        let stride = if moving && !sitting { phase.sin() * 4.5 } else { 0.0 };
        let tail_sway = (phase * 1.3).sin() * 3.0;
        // Arched bushy fox tail + signature snowy white tip
        let _ = self.fill_poly(
            fx,
            fy,
            dir,
            &[(-12.0, 1.0), (-24.0, -5.0 + tail_sway), (-32.0, -2.0 + tail_sway), (-28.0, 6.0 + tail_sway), (-14.0, 6.0)],
            0.85,
            0.35,
            0.12,
            0.99,
        );
        let _ = self.fill_poly(
            fx,
            fy,
            dir,
            &[(-26.0, -3.5 + tail_sway), (-33.0, -1.5 + tail_sway), (-28.5, 5.5 + tail_sway)],
            0.99,
            0.99,
            0.99,
            0.99,
        );
        // Black stockings & legs
        if sitting {
            let _ = self.fill_poly(
                fx,
                fy,
                dir,
                &[(3.0, 2.0), (5.5, 13.0), (11.0, 13.0), (9.0, 2.0)],
                0.12,
                0.15,
                0.20,
                0.98,
            );
            let _ = self.fill_poly(
                fx,
                fy,
                dir,
                &[(-13.0, 2.0), (-9.0, -11.0), (8.0, -9.0), (9.0, 5.0), (-11.0, 8.0)],
                0.91,
                0.42,
                0.15,
                0.99,
            );
        } else {
            let _ = self.fill_poly(
                fx,
                fy,
                dir,
                &[(-12.0, 2.0), (-14.0 + stride, 13.5), (-9.5 + stride, 13.5), (-7.0, 3.0)],
                0.12,
                0.15,
                0.20,
                0.98,
            );
            let _ = self.fill_poly(
                fx,
                fy,
                dir,
                &[(7.0, 2.0), (8.5 - stride, 13.5), (12.5 - stride, 13.5), (11.5, 2.0)],
                0.12,
                0.15,
                0.20,
                0.98,
            );
            let _ = self.fill_poly(
                fx,
                fy,
                dir,
                &[(-14.0, 1.0), (-10.0, -7.5), (10.5, -8.5), (13.0, -1.5), (9.0, 5.0), (-11.0, 4.5)],
                0.91,
                0.42,
                0.15,
                0.99,
            );
        }
        // Creamy chest bib & festive scarf
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.99, g: 0.96, b: 0.90, a: 0.98 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: fx + 9.0 * dir, y: fy - 1.5 },
                radiusX: 5.5,
                radiusY: 4.5,
            },
            &self.bulb_brush,
        );
        let head_y = if sitting { -13.5 } else { -10.0 };
        let snout_y = if looking_up { head_y - 7.0 } else { head_y + 1.5 };
        // Sculpted fox head + white cheeks
        let _ = self.fill_poly(
            fx,
            fy,
            dir,
            &[(6.5, head_y + 5.0), (9.0, head_y - 5.5), (17.5, head_y - 4.5), (25.5, snout_y), (16.5, head_y + 4.5)],
            0.93,
            0.44,
            0.16,
            0.99,
        );
        // Upright vulpine ears
        let _ = self.fill_poly(
            fx,
            fy,
            dir,
            &[(9.0, head_y - 4.5), (7.5, head_y - 14.0), (14.5, head_y - 6.0)],
            0.12,
            0.15,
            0.20,
            1.0,
        );
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.06, g: 0.08, b: 0.12, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: fx + 25.0 * dir, y: fy + snout_y },
                radiusX: 1.8,
                radiusY: 1.5,
            },
            &self.bulb_brush,
        );
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: fx + 16.0 * dir, y: fy + head_y - 1.5 },
                radiusX: 1.5,
                radiusY: 1.5,
            },
            &self.bulb_brush,
        );
        Ok(())
    }

    unsafe fn draw_hare_d2d(&self, bx: f32, by: f32, dir: f32, on_ground: bool) -> Result<()> {
        let stretch = if on_ground { 0.0 } else { 3.5 };
        // Fluffy cotton tail
        self.snow_brush.SetOpacity(0.98);
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: bx - 12.5 * dir, y: by - 1.0 },
                radiusX: 4.5,
                radiusY: 4.5,
            },
            &self.snow_brush,
        );
        // Snowshoe hind foot
        let _ = self.fill_poly(
            bx,
            by,
            dir,
            &[(-11.0, 5.5), (-3.0, 4.5), (2.0 + stretch, 9.5), (-11.0, 9.5)],
            0.89,
            0.93,
            0.98,
            0.98,
        );
        // Rounded Arctic hare body & head
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: bx - 2.0 * dir, y: by + 0.5 },
                radiusX: 10.5,
                radiusY: 8.2,
            },
            &self.snow_brush,
        );
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: bx + 8.5 * dir, y: by - 6.5 },
                radiusX: 6.4,
                radiusY: 5.5,
            },
            &self.snow_brush,
        );
        // Tall winter ears with black tips
        let _ = self.fill_poly(
            bx,
            by,
            dir,
            &[(5.0, -10.5), (1.5, -26.5), (7.5, -24.5), (9.5, -10.5)],
            0.97,
            0.99,
            1.0,
            0.99,
        );
        let _ = self.fill_poly(
            bx,
            by,
            dir,
            &[(2.2, -23.0), (1.5, -26.8), (7.5, -24.5), (6.5, -21.5)],
            0.12,
            0.16,
            0.22,
            0.99,
        );
        // Rose nose & dark glossy eye
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.96, g: 0.45, b: 0.62, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: bx + 14.5 * dir, y: by - 6.0 },
                radiusX: 1.5,
                radiusY: 1.3,
            },
            &self.bulb_brush,
        );
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.06, g: 0.09, b: 0.14, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: bx + 10.2 * dir, y: by - 7.8 },
                radiusX: 1.5,
                radiusY: 1.5,
            },
            &self.bulb_brush,
        );
        Ok(())
    }

    unsafe fn draw_owl_d2d(&self, ox_pos: f32, oy_pos: f32, time: f32) -> Result<()> {
        let flap = (time * 8.0).sin() * 9.5;
        // Sweeping snowy wings
        let _ = self.fill_poly(
            ox_pos,
            oy_pos,
            1.0,
            &[(-7.0, -2.0), (-23.0, -10.0 + flap), (-18.0, 4.0 + flap * 0.4), (-6.0, 5.0)],
            0.90,
            0.95,
            0.99,
            0.97,
        );
        let _ = self.fill_poly(
            ox_pos,
            oy_pos,
            1.0,
            &[(7.0, -2.0), (23.0, -10.0 + flap), (18.0, 4.0 + flap * 0.4), (6.0, 5.0)],
            0.90,
            0.95,
            0.99,
            0.97,
        );
        // Snowy owl torso + head
        self.snow_brush.SetOpacity(0.99);
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: ox_pos, y: oy_pos + 2.0 },
                radiusX: 9.5,
                radiusY: 11.2,
            },
            &self.snow_brush,
        );
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: ox_pos, y: oy_pos - 9.0 },
                radiusX: 8.6,
                radiusY: 7.4,
            },
            &self.snow_brush,
        );
        // Bright golden owl eyes + hooked beak
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.98, g: 0.75, b: 0.14, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: ox_pos - 3.6, y: oy_pos - 9.5 },
                radiusX: 2.3,
                radiusY: 2.3,
            },
            &self.bulb_brush,
        );
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: ox_pos + 3.6, y: oy_pos - 9.5 },
                radiusX: 2.3,
                radiusY: 2.3,
            },
            &self.bulb_brush,
        );
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.06, g: 0.08, b: 0.12, a: 1.0 });
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: ox_pos - 3.6, y: oy_pos - 9.5 },
                radiusX: 1.1,
                radiusY: 1.1,
            },
            &self.bulb_brush,
        );
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: ox_pos + 3.6, y: oy_pos - 9.5 },
                radiusX: 1.1,
                radiusY: 1.1,
            },
            &self.bulb_brush,
        );
        let _ = self.fill_poly(
            ox_pos,
            oy_pos,
            1.0,
            &[(-1.6, -7.8), (1.6, -7.8), (0.0, -4.2)],
            0.20,
            0.25,
            0.33,
            1.0,
        );
        Ok(())
    }

    unsafe fn draw_snowman_d2d(
        &self,
        sm: &Snowman,
        sx: f32,
        ground_y: f32,
        time: f32,
    ) -> Result<()> {
        let dir = if sm.shoveling || sm.returning_home {
            sm.shovel_dir
        } else if sm.is_right {
            -1.0
        } else {
            1.0
        };
        let bob = (time * if sm.shoveling || sm.returning_home { 4.2 } else { 1.8 }).sin() * 1.8;
        let gy = ground_y + bob;

        self.snow_brush.SetOpacity(0.98);
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: sx, y: gy - 4.0 },
                radiusX: 19.0,
                radiusY: 19.0,
            },
            &self.snow_brush,
        );
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: sx, y: gy - 29.0 },
                radiusX: 14.5,
                radiusY: 14.5,
            },
            &self.snow_brush,
        );

        // Festive scarf
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.86, g: 0.18, b: 0.22, a: 0.98 });
        self.d2d_context.DrawLine(
            D2D_POINT_2F { x: sx - 11.0, y: gy - 42.0 },
            D2D_POINT_2F { x: sx + 11.0, y: gy - 42.0 },
            &self.bulb_brush,
            4.5,
            None,
        );

        // Head + carrot nose + top hat
        self.snow_brush.SetOpacity(0.99);
        self.d2d_context.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { x: sx, y: gy - 52.0 },
                radiusX: 11.2,
                radiusY: 11.2,
            },
            &self.snow_brush,
        );
        let _ = self.fill_poly(
            sx,
            gy,
            dir,
            &[(3.0, -53.0), (14.0, -51.0), (3.0, -49.5)],
            0.98,
            0.46,
            0.09,
            1.0,
        );
        let _ = self.fill_poly(
            sx,
            gy,
            1.0,
            &[(-9.0, -73.0), (9.0, -73.0), (9.0, -61.0), (-9.0, -61.0)],
            0.18,
            0.23,
            0.31,
            1.0,
        );
        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.12, g: 0.16, b: 0.23, a: 1.0 });
        self.d2d_context.DrawLine(
            D2D_POINT_2F { x: sx - 13.0, y: gy - 61.0 },
            D2D_POINT_2F { x: sx + 13.0, y: gy - 61.0 },
            &self.bulb_brush,
            2.5,
            None,
        );

        if sm.shoveling {
            let scoop = sm.shovel_phase.sin();
            let lift = scoop.max(0.0) * 14.0;
            let thrust = sm.shovel_phase.cos() * 6.0;
            let grip_x = sx - 4.0 * dir + thrust * dir * 0.4;
            let grip_y = gy - 28.0 - lift * 0.35;
            let blade_x = sx + 31.0 * dir + thrust * dir;
            let blade_y = gy + 6.0 - lift * 1.15;

            // Twig arms + wooden handle
            self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.36, g: 0.25, b: 0.20, a: 1.0 });
            self.d2d_context.DrawLine(
                D2D_POINT_2F { x: sx - 11.0 * dir, y: gy - 32.0 },
                D2D_POINT_2F { x: grip_x, y: grip_y },
                &self.bulb_brush,
                2.5,
                None,
            );
            self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.71, g: 0.33, b: 0.04, a: 1.0 });
            self.d2d_context.DrawLine(
                D2D_POINT_2F { x: grip_x - 5.0 * dir, y: grip_y - 6.0 },
                D2D_POINT_2F { x: blade_x, y: blade_y },
                &self.bulb_brush,
                3.2,
                None,
            );
            // Steel scoop blade
            let _ = self.fill_poly(
                blade_x,
                blade_y,
                dir,
                &[(0.0, -9.0), (14.0, -6.5), (12.5, 8.5), (0.0, 7.0)],
                0.68,
                0.76,
                0.85,
                0.98,
            );
            if scoop > -0.2 {
                self.snow_brush.SetOpacity(0.98);
                self.d2d_context.FillEllipse(
                    &D2D1_ELLIPSE {
                        point: D2D_POINT_2F { x: blade_x + 7.0 * dir, y: blade_y - 5.0 },
                        radiusX: 7.0,
                        radiusY: 4.5,
                    },
                    &self.snow_brush,
                );
            }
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

            // 1. Window snowdrifts first
            if cfg.snow_accumulation {
                for surf in &world.window_drifts {
                    let _ = self.draw_drift_surface(surf, ox, oy, mw);
                }
            }

            // 2. Snowy spruce tree BEFORE desktop snowdrifts so rising snowdrifts bury it bottom-up
            if cfg.critters_enabled {
                let tx = world.fable.tree_x - ox;
                if tx >= -80.0 && tx <= mw + 80.0 {
                    self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.27, g: 0.17, b: 0.12, a: 1.0 });
                    self.d2d_context.DrawLine(
                        D2D_POINT_2F { x: tx, y: taskbar_y },
                        D2D_POINT_2F { x: tx, y: taskbar_y - 165.0 },
                        &self.bulb_brush,
                        9.0,
                        None,
                    );
                    self.d2d_context.DrawLine(
                        D2D_POINT_2F { x: tx - 2.0, y: taskbar_y - 104.0 },
                        D2D_POINT_2F { x: tx - 32.0, y: taskbar_y - 117.0 },
                        &self.bulb_brush,
                        4.2,
                        None,
                    );

                    let tiers = [
                        (32.0f32, 56.0f32, 13.0f32),
                        (54.0, 48.0, 12.0),
                        (76.0, 40.0, 11.0),
                        (98.0, 32.0, 9.0),
                        (120.0, 24.0, 7.0),
                        (142.0, 16.0, 5.0),
                    ];
                    for (by, span, droop) in tiers {
                        let y0 = taskbar_y - by;
                        self.bulb_brush.SetColor(&D2D1_COLOR_F { r: 0.08, g: 0.30, b: 0.21, a: 0.98 });
                        self.d2d_context.DrawLine(
                            D2D_POINT_2F { x: tx, y: y0 },
                            D2D_POINT_2F { x: tx - span, y: y0 + droop },
                            &self.bulb_brush,
                            11.0,
                            None,
                        );
                        self.d2d_context.DrawLine(
                            D2D_POINT_2F { x: tx, y: y0 },
                            D2D_POINT_2F { x: tx + span, y: y0 + droop },
                            &self.bulb_brush,
                            11.0,
                            None,
                        );
                        self.snow_brush.SetOpacity(0.88);
                        self.d2d_context.DrawLine(
                            D2D_POINT_2F { x: tx - 3.0, y: y0 - 4.0 },
                            D2D_POINT_2F { x: tx - span * 0.85, y: y0 + droop - 4.0 },
                            &self.snow_brush,
                            4.5,
                            None,
                        );
                        self.d2d_context.DrawLine(
                            D2D_POINT_2F { x: tx + 3.0, y: y0 - 4.0 },
                            D2D_POINT_2F { x: tx + span * 0.85, y: y0 + droop - 4.0 },
                            &self.snow_brush,
                            4.5,
                            None,
                        );
                    }
                    let _ = self.draw_red_star_topper(tx, taskbar_y - 173.0, world.time);
                }
            }

            if cfg.snowmen_enabled {
                for sm in &world.snowmen {
                    if !sm.shoveling && !sm.returning_home {
                        let sx = sm.x - ox;
                        if sx >= -50.0 && sx <= mw + 50.0 {
                            let _ = self.draw_snowman_d2d(sm, sx, taskbar_y - 13.0, world.time);
                        }
                    }
                }
            }

            // 3. Main desktop snowpack (can swell up to 100% of screen height!)
            if cfg.snow_accumulation {
                let _ = self.draw_drift_surface(&world.taskbar_drift, ox, oy, mw);
            }

            if cfg.snowmen_enabled {
                for sm in &world.snowmen {
                    if sm.shoveling || sm.returning_home {
                        let sx = sm.x - ox;
                        if sx >= -60.0 && sx <= mw + 60.0 {
                            let _ = self.draw_snowman_d2d(sm, sx, taskbar_y - 13.0, world.time);
                        }
                    }
                }
            }

            // 4. Crystalline 6-branch snowflakes (never round!) + star burst shards
            for f in &world.flakes {
                let lx = f.x - ox;
                let ly = f.y - oy;
                if lx >= -12.0 && lx <= mw + 12.0 && ly >= -12.0 && ly <= mh + 12.0 {
                    self.snow_brush.SetOpacity(0.32 + f.z * 0.65);
                    let arm = 2.2 + f.radius * 1.45;
                    for a in 0..3 {
                        let ang = f.tilt + (a as f32) * (std::f32::consts::PI / 3.0);
                        let dx = ang.cos() * arm;
                        let dy = ang.sin() * arm;
                        self.d2d_context.DrawLine(
                            D2D_POINT_2F { x: lx - dx, y: ly - dy },
                            D2D_POINT_2F { x: lx + dx, y: ly + dy },
                            &self.snow_brush,
                            1.15,
                            None,
                        );
                    }
                }
            }

            for b in &world.bursts {
                let lx = b.x - ox;
                let ly = b.y - oy;
                self.snow_brush.SetOpacity((b.life / 0.9).min(0.95));
                let arm = b.radius * 1.4;
                self.d2d_context.DrawLine(
                    D2D_POINT_2F { x: lx - arm, y: ly },
                    D2D_POINT_2F { x: lx + arm, y: ly },
                    &self.snow_brush,
                    1.0,
                    None,
                );
                self.d2d_context.DrawLine(
                    D2D_POINT_2F { x: lx, y: ly - arm },
                    D2D_POINT_2F { x: lx, y: ly + arm },
                    &self.snow_brush,
                    1.0,
                    None,
                );
            }

            // 5. Taskbar garlands along the bottom edge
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

            // 6. Realistic multi-part Critters, Crow & Cheese fable
            if cfg.critters_enabled {
                if world.fable.phase != FablePhase::Idle {
                    let cx = world.fable.crow_x - ox;
                    let cy = world.fable.crow_y - oy;
                    if cx >= -40.0 && cx <= mw + 40.0 {
                        let flying = matches!(
                            world.fable.phase,
                            FablePhase::CrowArriving | FablePhase::CrowDeparting
                        );
                        let dir = if matches!(world.fable.phase, FablePhase::CrowDeparting) {
                            1.0
                        } else {
                            -1.0
                        };
                        let _ = self.draw_crow_d2d(
                            cx,
                            cy,
                            dir,
                            flying,
                            world.time * 14.0,
                            world.fable.has_cheese_in_beak,
                            world.fable.phase == FablePhase::CrowCawing,
                        );
                    }
                    if world.fable.phase == FablePhase::CheeseFalling {
                        let chx = world.fable.cheese_x - ox;
                        let chy = world.fable.cheese_y - oy;
                        let _ = self.fill_poly(
                            chx,
                            chy,
                            1.0,
                            &[(-7.0, 2.0), (0.0, -6.0), (7.0, 3.0)],
                            0.98,
                            0.80,
                            0.08,
                            1.0,
                        );
                    }
                }

                if world.wb_scene.guard_crow_active {
                    let gx = world.wb_scene.guard_crow_x - ox;
                    let gy = world.wb_scene.guard_crow_y - oy;
                    if gx >= -40.0 && gx <= mw + 40.0 {
                        let _ = self.draw_crow_d2d(
                            gx,
                            gy,
                            if world.wb_scene.sub_phase >= 2 { 1.0 } else { -1.0 },
                            true,
                            world.time * 15.0,
                            false,
                            world.wb_scene.sub_phase == 2,
                        );
                    }
                }

                if world.wb_scene.toy_ball_active {
                    let p = world.wb_scene.toy_ball_progress;
                    let tbx = world.wb_scene.toy_ball_from_x
                        + (world.wb_scene.toy_ball_to_x - world.wb_scene.toy_ball_from_x) * p
                        - ox;
                    let tby = world.ground_y - 10.0 - (p * std::f32::consts::PI).sin() * 44.0 - oy;
                    self.snow_brush.SetOpacity(0.96);
                    self.d2d_context.FillEllipse(
                        &D2D1_ELLIPSE {
                            point: D2D_POINT_2F { x: tbx, y: tby },
                            radiusX: 5.5,
                            radiusY: 5.5,
                        },
                        &self.snow_brush,
                    );
                }

                for c in &world.critters {
                    let lx = c.x - ox;
                    let ly = c.y - oy;
                    if lx >= -45.0 && lx <= mw + 45.0 {
                        let is_burrowed = (matches!(c.kind, CritterKind::Wolf) && world.wb_scene.wolf_burrowed)
                            || (matches!(c.kind, CritterKind::Bunny) && world.wb_scene.bunny_burrowed);
                        if is_burrowed {
                            self.snow_brush.SetOpacity(0.96);
                            self.d2d_context.FillEllipse(
                                &D2D1_ELLIPSE {
                                    point: D2D_POINT_2F { x: lx, y: ly + 4.0 },
                                    radiusX: 21.0,
                                    radiusY: 10.5,
                                },
                                &self.snow_brush,
                            );
                        } else {
                            let dir = if c.facing >= 0.0 { 1.0 } else { -1.0 };
                            let moving = c.vx.abs() > 14.0;
                            match c.kind {
                                CritterKind::Wolf => {
                                    let howl = world.wb_scene.mode == WbSceneMode::HowlChorus;
                                    let _ = self.draw_wolf_d2d(lx, ly, dir, c.phase, moving, howl);
                                }
                                CritterKind::Fox => {
                                    let sitting = matches!(
                                        world.fable.phase,
                                        FablePhase::FoxSitting | FablePhase::CrowCawing | FablePhase::CheeseFalling
                                    ) && !moving;
                                    let _ = self.draw_fox_d2d(lx, ly, dir, c.phase, moving, sitting, sitting);
                                }
                                CritterKind::Bunny => {
                                    let _ = self.draw_hare_d2d(lx, ly, dir, c.on_ground);
                                }
                                CritterKind::Owl => {
                                    let _ = self.draw_owl_d2d(lx, ly, world.time);
                                }
                            }
                        }
                    }
                }
            }

            if cfg.snowmen_enabled && cfg.snowballs_enabled {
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
    summary: 'Неравномерные сугробы от ветра на панели и окнах, смахивание снега курсором мыши, отключаемые снежки и зверята.',
    language: 'rust',
    content: `use rand::Rng;
use crate::config::AppConfig;
use crate::monitors::{MonitorOverlay, WindowTopEdge};

pub struct Snowflake {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub radius: f32,
    pub vy: f32,
    pub phase: f32,
    pub tilt: f32,
}

pub struct SnowBurst {
    pub x: f32,
    pub y: f32,
    pub vx: f32,
    pub vy: f32,
    pub radius: f32,
    pub life: f32,
}

pub struct SnowDriftSurface {
    pub id: isize,
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub max_height: f32,
    pub bin_size: f32,
    pub bins: Vec<f32>,
}

impl SnowDriftSurface {
    pub fn new(id: isize, left: f32, top: f32, width: f32, max_height: f32, bin_size: f32) -> Self {
        let count = ((width / bin_size).ceil() as usize).max(4);
        Self {
            id,
            left,
            top,
            width,
            max_height,
            bin_size,
            bins: vec![0.0; count],
        }
    }

    pub fn deposit(&mut self, hit_x: f32, amount: f32, wind: f32) -> bool {
        let rel = hit_x - self.left;
        if rel < 0.0 || rel > self.width || self.bins.is_empty() {
            return false;
        }
        let center_bin = ((rel / self.bin_size) as isize).clamp(0, self.bins.len() as isize - 1);
        let full_screen = self.max_height > 160.0;
        let last = self.bins.len().saturating_sub(1).max(1) as f32;
        for offset in -2isize..=2 {
            let b = center_bin + offset;
            if b < 0 || b >= self.bins.len() as isize {
                continue;
            }
            let b_idx = b as usize;
            let norm_x = b_idx as f32 / last;
            let wind_bias = (1.0 + wind * (norm_x - 0.5) * 0.72).clamp(0.55, 1.35);
            let edge_taper = if full_screen {
                0.92 + (norm_x * std::f32::consts::PI).sin() * 0.08
            } else {
                0.35 + (norm_x * std::f32::consts::PI).sin() * 0.65
            };
            let cap = if full_screen {
                self.max_height
            } else {
                self.max_height * wind_bias.min(1.25) * edge_taper
            };
            let weight = match offset.abs() {
                0 => 0.85,
                1 => 0.52,
                _ => 0.18,
            };
            if self.bins[b_idx] < cap {
                self.bins[b_idx] = (self.bins[b_idx] + amount * weight).min(cap);
            }
        }
        true
    }

    pub fn height_at(&self, x: f32) -> f32 {
        if self.bins.is_empty() {
            return 0.0;
        }
        let idx = (((x - self.left) / self.bin_size) as isize).clamp(0, self.bins.len() as isize - 1) as usize;
        self.bins[idx]
    }

    pub fn relax(&mut self, wind: f32, dt: f32) {
        let max_slope = 1.85;
        for i in 0..self.bins.len().saturating_sub(1) {
            let diff = self.bins[i] - self.bins[i + 1];
            if diff.abs() > max_slope {
                let transfer = (diff.abs() - max_slope) * 0.28;
                if diff > 0.0 {
                    self.bins[i] -= transfer;
                    self.bins[i + 1] += transfer;
                } else {
                    self.bins[i] += transfer;
                    self.bins[i + 1] -= transfer;
                }
            }
        }
        if wind.abs() > 0.2 && self.bins.len() > 2 {
            let dir: isize = if wind > 0.0 { 1 } else { -1 };
            for i in 1..self.bins.len() - 1 {
                let next = (i as isize + dir) as usize;
                if self.bins[i] > 2.0 {
                    let creep = (self.bins[i] * 0.035).min(wind.abs() * dt * 2.4);
                    self.bins[i] -= creep;
                    self.bins[next] = (self.bins[next] + creep).min(self.max_height);
                }
            }
        }
    }

    pub fn sweep_with_cursor(
        &mut self,
        cx: f32,
        cy: f32,
        vx: f32,
        vy: f32,
        bursts: &mut Vec<SnowBurst>,
    ) {
        let speed = (vx * vx + vy * vy).sqrt();
        if speed < 1.2 {
            return;
        }
        let radius = 42.0;
        if cx < self.left - radius || cx > self.left + self.width + radius {
            return;
        }
        if cy < self.top - self.max_height - 28.0 || cy > self.top + 18.0 {
            return;
        }
        let mut rng = rand::thread_rng();
        for (i, h) in self.bins.iter_mut().enumerate() {
            if *h <= 0.25 {
                continue;
            }
            let bx = self.left + (i as f32 + 0.5) * self.bin_size;
            let dx = (bx - cx).abs();
            let crest_y = self.top - *h;
            if dx < radius && cy >= crest_y - 28.0 && cy <= self.top + 18.0 {
                let falloff = 1.0 - dx / radius;
                let target_height = (self.top - cy - 10.0).max(0.0);
                let carve = if *h > target_height {
                    ((*h - target_height) * 0.68 * falloff).max(2.5 * falloff).min(*h)
                } else {
                    (*h * 0.42 * falloff).min(*h)
                };
                *h -= carve;
                if carve > 0.35 && bursts.len() < 180 {
                    bursts.push(SnowBurst {
                        x: bx,
                        y: self.top - *h,
                        vx: vx * 7.5 + rng.gen_range(-55.0..55.0),
                        vy: vy * 6.0 - rng.gen_range(30.0..95.0),
                        radius: rng.gen_range(1.6..3.4),
                        life: 0.75,
                    });
                }
            }
        }
    }
}

pub enum CritterKind {
    Fox,
    Wolf,
    Bunny,
    Owl,
}

pub struct Critter {
    pub kind: CritterKind,
    pub x: f32,
    pub y: f32,
    pub vx: f32,
    pub vy: f32,
    pub facing: f32,
    pub phase: f32,
    pub on_ground: bool,
    pub cooldown: f32,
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

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum FablePhase {
    Idle,
    CrowArriving,
    FoxSitting,
    CrowCawing,
    CheeseFalling,
    FoxEating,
    CrowDeparting,
}

pub struct FableState {
    pub phase: FablePhase,
    pub timer: f32,
    pub cooldown: f32,
    pub tree_x: f32,
    pub crow_x: f32,
    pub crow_y: f32,
    pub has_cheese_in_beak: bool,
    pub cheese_x: f32,
    pub cheese_y: f32,
    pub cheese_vy: f32,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum WbSceneMode {
    Chase,
    BurrowSnow,
    TreeScare,
    BunnyTease,
    SnowballToss,
    HowlChorus,
    LeapfrogSlide,
}

pub struct WbSceneState {
    pub mode: WbSceneMode,
    pub timer: f32,
    pub sub_phase: u8,
    pub sub_timer: f32,
    pub burrower_is_wolf: bool,
    pub tree_jumper_is_wolf: bool,
    pub snow_x: f32,
    pub toy_ball_active: bool,
    pub toy_ball_from_x: f32,
    pub toy_ball_to_x: f32,
    pub toy_ball_progress: f32,
    pub guard_crow_active: bool,
    pub guard_crow_x: f32,
    pub guard_crow_y: f32,
    pub wolf_burrowed: bool,
    pub bunny_burrowed: bool,
}

pub struct FrameEvents {
    pub snowball_splat: bool,
    pub critter_chirp: bool,
    pub crow_caw: bool,
    pub cheese_eat: bool,
    pub wolf_howl: bool,
}

pub struct Snowman {
    pub is_right: bool,
    pub x: f32,
    pub shoveling: bool,
    pub shovel_phase: f32,
    pub shovel_dir: f32,
    pub returning_home: bool,
}

pub struct WorldState {
    pub time: f32,
    pub min_x: f32,
    pub max_x: f32,
    pub min_y: f32,
    pub ground_y: f32,
    pub flakes: Vec<Snowflake>,
    pub bursts: Vec<SnowBurst>,
    pub taskbar_drift: SnowDriftSurface,
    pub window_drifts: Vec<SnowDriftSurface>,
    pub critters: Vec<Critter>,
    pub snowmen: Vec<Snowman>,
    pub fable: FableState,
    pub wb_scene: WbSceneState,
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
        let taskbar_top = monitors
            .iter()
            .find(|m| m.is_primary)
            .map(|m| m.taskbar_top as f32)
            .unwrap_or(1040.0);
        let ground_y = taskbar_top - 14.0;
        let tree_x = (min_x + (max_x - min_x) * 0.74).clamp(min_x + 240.0, max_x - 165.0);

        let flakes = (0..135)
            .map(|_| {
                let z = rng.gen_range(0.25..1.0);
                Snowflake {
                    x: rng.gen_range(min_x..max_x),
                    y: rng.gen_range(min_y..ground_y),
                    z,
                    radius: 1.2 + z * 3.1,
                    vy: 22.0 + z * 48.0,
                    phase: rng.gen_range(0.0..std::f32::consts::TAU),
                    tilt: rng.gen_range(0.0..std::f32::consts::PI),
                }
            })
            .collect();

        let critters = vec![
            Critter { kind: CritterKind::Fox, x: min_x + 240.0, y: ground_y, vx: 0.0, vy: 0.0, facing: 1.0, phase: 0.0, on_ground: true, cooldown: 0.0 },
            Critter { kind: CritterKind::Wolf, x: max_x - 420.0, y: ground_y, vx: 0.0, vy: 0.0, facing: 1.0, phase: 0.0, on_ground: true, cooldown: 0.0 },
            Critter { kind: CritterKind::Bunny, x: min_x + 420.0, y: ground_y, vx: 0.0, vy: 0.0, facing: -1.0, phase: 0.0, on_ground: true, cooldown: 0.0 },
            Critter { kind: CritterKind::Owl, x: max_x - 280.0, y: min_y + 120.0, vx: 0.0, vy: 0.0, facing: 1.0, phase: 0.0, on_ground: false, cooldown: 0.0 },
        ];

        Self {
            time: 0.0,
            min_x,
            max_x,
            min_y,
            ground_y,
            flakes,
            bursts: Vec::new(),
            taskbar_drift: SnowDriftSurface::new(0, min_x, taskbar_top, max_x - min_x, (taskbar_top - min_y + 12.0).max(240.0), 8.0),
            window_drifts: Vec::new(),
            critters,
            snowmen: vec![
                Snowman { is_right: false, x: min_x + 46.0, shoveling: false, shovel_phase: 0.0, shovel_dir: 1.0, returning_home: false },
                Snowman { is_right: true, x: max_x - 46.0, shoveling: false, shovel_phase: 0.9, shovel_dir: -1.0, returning_home: false },
            ],
            fable: FableState {
                phase: FablePhase::Idle,
                timer: 0.0,
                cooldown: 4.5,
                tree_x,
                crow_x: max_x + 40.0,
                crow_y: ground_y - 190.0,
                has_cheese_in_beak: true,
                cheese_x: 0.0,
                cheese_y: 0.0,
                cheese_vy: 0.0,
            },
            wb_scene: WbSceneState {
                mode: WbSceneMode::Chase,
                timer: 5.5,
                sub_phase: 0,
                sub_timer: 0.0,
                burrower_is_wolf: false,
                tree_jumper_is_wolf: false,
                snow_x: min_x + 360.0,
                toy_ball_active: false,
                toy_ball_from_x: 0.0,
                toy_ball_to_x: 0.0,
                toy_ball_progress: 0.0,
                guard_crow_active: false,
                guard_crow_x: max_x + 40.0,
                guard_crow_y: ground_y - 160.0,
                wolf_burrowed: false,
                bunny_burrowed: false,
            },
            snowballs: Vec::new(),
            splats: Vec::new(),
            snowball_timer: 6.0,
        }
    }

    pub fn sync_window_surfaces(&mut self, windows: &[WindowTopEdge]) {
        let mut next = Vec::with_capacity(windows.len());
        for w in windows {
            if let Some(mut existing) = self.window_drifts.iter().position(|s| s.id == w.id).map(|idx| self.window_drifts.swap_remove(idx)) {
                if (existing.width - w.width).abs() < 8.0 {
                    existing.left = w.left;
                    existing.top = w.top;
                    next.push(existing);
                    continue;
                }
            }
            next.push(SnowDriftSurface::new(w.id, w.left, w.top, w.width, 120.0, 8.0));
        }
        self.window_drifts = next;
    }

    pub fn clear_drifts(&mut self) {
        self.taskbar_drift.bins.fill(0.0);
        for surf in &mut self.window_drifts {
            surf.bins.fill(0.0);
        }
    }

    pub fn clear_snowballs(&mut self) {
        self.snowballs.clear();
        self.splats.clear();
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

    pub fn update(
        &mut self,
        dt: f32,
        cursor_x: f32,
        cursor_y: f32,
        cursor_vx: f32,
        cursor_vy: f32,
        cfg: &AppConfig,
    ) -> FrameEvents {
        self.time += dt;
        let mut events = FrameEvents {
            snowball_splat: false,
            critter_chirp: false,
            crow_caw: false,
            cheese_eat: false,
            wolf_howl: false,
        };
        let mut rng = rand::thread_rng();
        let live_wind = cfg.wind_strength + (self.time * 0.55).sin() * 0.22;

        if cfg.snow_accumulation {
            self.taskbar_drift.sweep_with_cursor(cursor_x, cursor_y, cursor_vx, cursor_vy, &mut self.bursts);
            let blizzard = (0.35 + self.flakes.len() as f32 / 34.0) * dt;
            for _ in 0..12 {
                let hit_x = rng.gen_range(self.min_x..self.max_x);
                self.taskbar_drift.deposit(hit_x, blizzard * 3.8, live_wind);
            }
            self.taskbar_drift.relax(live_wind, dt);
            for surf in &mut self.window_drifts {
                surf.sweep_with_cursor(cursor_x, cursor_y, cursor_vx, cursor_vy, &mut self.bursts);
                let hit_x = surf.left + rng.gen_range(0.0..surf.width.max(1.0));
                surf.deposit(hit_x, blizzard * 2.4, live_wind);
                surf.relax(live_wind, dt);
            }
        }

        for f in &mut self.flakes {
            f.phase += dt * 1.5;
            f.tilt += dt * 1.2;
            let flutter = f.phase.sin() * 15.0 * f.z + (f.phase * 0.6).cos() * 7.0 * f.z;
            let prev_y = f.y;
            f.x += (flutter + live_wind * 56.0 * f.z) * dt;
            f.y += f.vy * dt;

            let mut landed = false;
            if cfg.snow_accumulation && f.z > 0.25 {
                for surf in &mut self.window_drifts {
                    let crest_y = surf.top - surf.height_at(f.x);
                    if f.x >= surf.left && f.x <= surf.left + surf.width && prev_y <= crest_y + 4.0 && f.y >= crest_y - 2.0 {
                        surf.deposit(f.x, 2.2 + f.radius * 1.05, live_wind);
                        landed = true;
                        break;
                    }
                }
                if !landed {
                    let crest_y = self.taskbar_drift.top - self.taskbar_drift.height_at(f.x);
                    if f.y >= crest_y - 2.0 && self.taskbar_drift.height_at(f.x) < self.taskbar_drift.max_height - 1.0 {
                        self.taskbar_drift.deposit(f.x, 2.2 + f.radius * 1.05, live_wind);
                        landed = true;
                    }
                }
            }

            if landed || f.y > self.ground_y + 18.0 {
                f.y = self.min_y - 6.0;
                f.x = rng.gen_range(self.min_x..self.max_x);
            }
            if f.x > self.max_x { f.x = self.min_x; }
            if f.x < self.min_x { f.x = self.max_x; }
        }

        self.bursts.retain_mut(|b| {
            b.life -= dt;
            b.vy += 260.0 * dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.life > 0.0
        });

        let surface_y_at = |x: f32| -> f32 {
            if cfg.snow_accumulation {
                let h = (self.taskbar_drift.height_at(x) - 8.0).max(0.0);
                (self.ground_y - h * 0.92).max(self.min_y + 46.0)
            } else {
                self.ground_y
            }
        };
        let avg_snow = if self.taskbar_drift.bins.is_empty() {
            0.0
        } else {
            self.taskbar_drift.bins.iter().sum::<f32>() / self.taskbar_drift.bins.len() as f32
        };
        let tree_accessible = !cfg.snow_accumulation || avg_snow < 145.0;

        if cfg.critters_enabled {
            let cursor_in_zone = cursor_y >= surface_y_at(cursor_x) - 175.0;
            let fox_x = self.critters.iter().find(|c| matches!(c.kind, CritterKind::Fox)).map(|c| c.x).unwrap_or(self.fable.tree_x - 42.0);
            let fox_ground_y = surface_y_at(fox_x);
            let wolf_x = self.critters.iter().find(|c| matches!(c.kind, CritterKind::Wolf)).map(|c| c.x).unwrap_or(self.min_x + 200.0);
            let bunny_x = self.critters.iter().find(|c| matches!(c.kind, CritterKind::Bunny)).map(|c| c.x).unwrap_or(self.min_x + 420.0);

            let perch_x = self.fable.tree_x - 24.0;
            let perch_y = self.ground_y - 115.0;
            let sit_x = self.fable.tree_x - 42.0;

            if (cursor_in_zone || !tree_accessible) && self.fable.phase != FablePhase::Idle && self.fable.phase != FablePhase::CrowDeparting {
                self.fable.phase = FablePhase::CrowDeparting;
                self.fable.timer = 0.0;
            }

            match self.fable.phase {
                FablePhase::Idle => {
                    if !cursor_in_zone && tree_accessible {
                        self.fable.cooldown -= dt;
                        if self.fable.cooldown <= 0.0 {
                            self.fable.phase = FablePhase::CrowArriving;
                            self.fable.crow_x = self.max_x + 36.0;
                            self.fable.crow_y = perch_y - 70.0;
                            self.fable.has_cheese_in_beak = true;
                            self.fable.timer = 0.0;
                        }
                    }
                }
                FablePhase::CrowArriving => {
                    let dx = perch_x - self.fable.crow_x;
                    let dy = perch_y - self.fable.crow_y;
                    let dist = (dx * dx + dy * dy).sqrt();
                    if dist <= 180.0 * dt + 3.0 {
                        self.fable.crow_x = perch_x;
                        self.fable.crow_y = perch_y;
                        self.fable.phase = FablePhase::FoxSitting;
                        self.fable.timer = 0.0;
                    } else {
                        self.fable.crow_x += (dx / dist) * 180.0 * dt;
                        self.fable.crow_y += (dy / dist) * 180.0 * dt;
                    }
                }
                FablePhase::FoxSitting => {
                    self.fable.timer += dt;
                    if (fox_x - sit_x).abs() < 12.0 && self.fable.timer >= 1.5 {
                        self.fable.phase = FablePhase::CrowCawing;
                        self.fable.timer = 0.0;
                        events.crow_caw = true;
                    }
                }
                FablePhase::CrowCawing => {
                    self.fable.timer += dt;
                    if self.fable.timer >= 0.45 {
                        self.fable.has_cheese_in_beak = false;
                        self.fable.cheese_x = self.fable.crow_x - 14.0;
                        self.fable.cheese_y = self.fable.crow_y + 2.0;
                        self.fable.cheese_vy = 15.0;
                        self.fable.phase = FablePhase::CheeseFalling;
                        self.fable.timer = 0.0;
                    }
                }
                FablePhase::CheeseFalling => {
                    self.fable.cheese_vy += 420.0 * dt;
                    self.fable.cheese_y += self.fable.cheese_vy * dt;
                    self.fable.cheese_x += (fox_x + 14.0 - self.fable.cheese_x) * (dt * 4.5).min(1.0);
                    if self.fable.cheese_y >= fox_ground_y - 3.0 {
                        self.fable.phase = FablePhase::FoxEating;
                        self.fable.timer = 0.0;
                        events.cheese_eat = true;
                    }
                }
                FablePhase::FoxEating => {
                    self.fable.timer += dt;
                    if self.fable.timer >= 1.6 {
                        self.fable.phase = FablePhase::CrowDeparting;
                        self.fable.timer = 0.0;
                    }
                }
                FablePhase::CrowDeparting => {
                    self.fable.crow_x += 175.0 * dt;
                    self.fable.crow_y -= 90.0 * dt;
                    if self.fable.crow_x > self.max_x + 48.0 || self.fable.crow_y < self.min_y - 40.0 {
                        self.fable.phase = FablePhase::Idle;
                        self.fable.cooldown = 12.0;
                    }
                }
            }

            if !cursor_in_zone {
                self.wb_scene.timer -= dt;
                self.wb_scene.sub_timer += dt;
                if self.wb_scene.timer <= 0.0 {
                    let avg_snow = if self.taskbar_drift.bins.is_empty() {
                        0.0
                    } else {
                        self.taskbar_drift.bins.iter().sum::<f32>() / self.taskbar_drift.bins.len() as f32
                    };
                    let mut choices = vec![
                        WbSceneMode::Chase,
                        WbSceneMode::BunnyTease,
                        WbSceneMode::SnowballToss,
                        WbSceneMode::HowlChorus,
                        WbSceneMode::LeapfrogSlide,
                    ];
                    if cfg.snow_accumulation && avg_snow >= 2.2 {
                        choices.push(WbSceneMode::BurrowSnow);
                        choices.push(WbSceneMode::BurrowSnow);
                    }
                    if self.fable.phase == FablePhase::Idle && tree_accessible {
                        choices.push(WbSceneMode::TreeScare);
                    }
                    choices.retain(|m| *m != self.wb_scene.mode);
                    let next_mode = choices[rng.gen_range(0..choices.len())];
                    self.wb_scene.mode = next_mode;
                    self.wb_scene.timer = rng.gen_range(5.5..8.5);
                    self.wb_scene.sub_phase = 0;
                    self.wb_scene.sub_timer = 0.0;
                    self.wb_scene.burrower_is_wolf = rng.gen_bool(0.45);
                    self.wb_scene.tree_jumper_is_wolf = rng.gen_bool(0.4);
                    self.wb_scene.snow_x = rng.gen_range((self.min_x + 180.0)..(self.max_x - 240.0).max(self.min_x + 220.0));
                    self.wb_scene.toy_ball_active = false;
                    self.wb_scene.guard_crow_active = false;
                    self.wb_scene.wolf_burrowed = false;
                    self.wb_scene.bunny_burrowed = false;
                    if next_mode == WbSceneMode::HowlChorus {
                        events.wolf_howl = true;
                    }
                }

                if self.wb_scene.mode == WbSceneMode::SnowballToss {
                    if !self.wb_scene.toy_ball_active && (wolf_x - bunny_x).abs() < 260.0 && self.wb_scene.sub_timer >= 0.8 {
                        self.wb_scene.toy_ball_active = true;
                        let wolf_throws = self.wb_scene.sub_phase % 2 == 0;
                        self.wb_scene.toy_ball_from_x = if wolf_throws { wolf_x } else { bunny_x };
                        self.wb_scene.toy_ball_to_x = if wolf_throws { bunny_x } else { wolf_x };
                        self.wb_scene.toy_ball_progress = 0.0;
                        self.wb_scene.sub_timer = 0.0;
                    } else if self.wb_scene.toy_ball_active {
                        self.wb_scene.toy_ball_progress += dt * 1.4;
                        if self.wb_scene.toy_ball_progress >= 1.0 {
                            self.wb_scene.toy_ball_active = false;
                            self.wb_scene.sub_phase = self.wb_scene.sub_phase.wrapping_add(1);
                            self.wb_scene.sub_timer = 0.0;
                        }
                    }
                }

                if self.wb_scene.mode == WbSceneMode::TreeScare {
                    let perch_y = self.ground_y - 108.0;
                    if self.wb_scene.sub_phase == 1 {
                        self.wb_scene.guard_crow_active = true;
                        let target_x = self.fable.tree_x - 24.0;
                        let dx = target_x - self.wb_scene.guard_crow_x;
                        let dy = (perch_y - 16.0) - self.wb_scene.guard_crow_y;
                        let dist = (dx * dx + dy * dy).sqrt().max(1.0);
                        if dist < 14.0 {
                            self.wb_scene.sub_phase = 2;
                            self.wb_scene.sub_timer = 0.0;
                            events.crow_caw = true;
                        } else {
                            self.wb_scene.guard_crow_x += (dx / dist) * 235.0 * dt;
                            self.wb_scene.guard_crow_y += (dy / dist) * 235.0 * dt;
                        }
                    } else if self.wb_scene.sub_phase >= 2 {
                        self.wb_scene.guard_crow_x += 185.0 * dt;
                        self.wb_scene.guard_crow_y -= 95.0 * dt;
                        if self.wb_scene.guard_crow_x > self.max_x + 48.0 {
                            self.wb_scene.guard_crow_active = false;
                        }
                    } else {
                        self.wb_scene.guard_crow_x = self.max_x + 36.0;
                        self.wb_scene.guard_crow_y = perch_y - 72.0;
                    }
                }
            } else {
                self.wb_scene.wolf_burrowed = false;
                self.wb_scene.bunny_burrowed = false;
                self.wb_scene.toy_ball_active = false;
                self.wb_scene.guard_crow_active = false;
            }

            let wb_mode = self.wb_scene.mode;
            let mut wolf_burrowed_next = self.wb_scene.wolf_burrowed;
            let mut bunny_burrowed_next = self.wb_scene.bunny_burrowed;
            let mut next_sub_phase = self.wb_scene.sub_phase;
            let mut reset_sub_timer = false;

            for c in &mut self.critters {
                c.cooldown = (c.cooldown - dt).max(0.0);
                match c.kind {
                    CritterKind::Fox => {
                        if cursor_in_zone {
                            let dx = cursor_x - c.x;
                            if dx.abs() > 30.0 {
                                c.vx += (dx.signum() * 190.0 - c.vx) * (dt * 5.0).min(1.0);
                            } else if c.on_ground && c.cooldown <= 0.0 && cursor_y < self.ground_y - 25.0 {
                                c.vy = -245.0;
                                c.on_ground = false;
                                c.cooldown = 2.0;
                                events.critter_chirp = true;
                            }
                        } else if !matches!(self.fable.phase, FablePhase::Idle | FablePhase::CrowDeparting) {
                            let to_tree = sit_x - c.x;
                            if to_tree.abs() > 9.0 {
                                c.vx += (to_tree.signum() * 135.0 - c.vx) * (dt * 6.5).min(1.0);
                            } else {
                                c.vx *= 0.65;
                            }
                        } else {
                            if c.vx.abs() < 15.0 { c.vx = 58.0; }
                            if c.x < self.min_x + 90.0 { c.vx = 58.0; }
                            if c.x > self.max_x - 100.0 { c.vx = -58.0; }
                        }
                        c.x = (c.x + c.vx * dt).clamp(self.min_x + 40.0, self.max_x - 40.0);
                        if c.vx.abs() > 2.0 { c.facing = c.vx.signum(); }
                        c.phase += dt * (2.5 + c.vx.abs() * 0.05);
                        let c_ground = if cfg.snow_accumulation {
                            (self.ground_y - (self.taskbar_drift.height_at(c.x) - 8.0).max(0.0) * 0.92).max(self.min_y + 46.0)
                        } else {
                            self.ground_y
                        };
                        if !c.on_ground {
                            c.vy += 650.0 * dt;
                            c.y += c.vy * dt;
                            if c.y >= c_ground {
                                c.y = c_ground;
                                c.vy = 0.0;
                                c.on_ground = true;
                            }
                        } else {
                            c.y += (c_ground - c.y) * (dt * 12.0).min(1.0);
                        }
                    }
                    CritterKind::Wolf => {
                        if cursor_in_zone {
                            wolf_burrowed_next = false;
                            let dx = cursor_x - c.x;
                            if dx.abs() > 26.0 {
                                c.vx += (dx.signum() * 215.0 - c.vx) * (dt * 5.0).min(1.0);
                            } else if c.on_ground && c.cooldown <= 0.0 {
                                c.vy = -195.0;
                                c.on_ground = false;
                                c.cooldown = 1.9;
                                events.critter_chirp = true;
                            }
                        } else {
                            match wb_mode {
                                WbSceneMode::Chase => {
                                    wolf_burrowed_next = false;
                                    let dx = bunny_x - c.x;
                                    if dx.abs() > 24.0 {
                                        c.vx += (dx.signum() * 195.0 - c.vx) * (dt * 5.0).min(1.0);
                                    } else if c.on_ground && c.cooldown <= 0.0 {
                                        c.vy = -180.0;
                                        c.on_ground = false;
                                        c.cooldown = 1.8;
                                    }
                                }
                                WbSceneMode::BurrowSnow => {
                                    if self.wb_scene.burrower_is_wolf {
                                        let to_snow = self.wb_scene.snow_x - c.x;
                                        if self.wb_scene.sub_phase == 0 {
                                            if to_snow.abs() > 16.0 {
                                                c.vx = to_snow.signum() * 145.0;
                                            } else {
                                                c.vx = 0.0;
                                                c.vy = -165.0;
                                                c.on_ground = false;
                                                next_sub_phase = 1;
                                                reset_sub_timer = true;
                                            }
                                        } else if self.wb_scene.sub_phase == 1 && c.on_ground {
                                            wolf_burrowed_next = true;
                                            c.vx = 0.0;
                                            if self.wb_scene.sub_timer > 3.0 {
                                                wolf_burrowed_next = false;
                                                next_sub_phase = 2;
                                                reset_sub_timer = true;
                                                c.vy = -215.0;
                                                c.on_ground = false;
                                            }
                                        }
                                    } else {
                                        wolf_burrowed_next = false;
                                        let to_look = (bunny_x - 44.0) - c.x;
                                        c.vx = if to_look.abs() > 14.0 { to_look.signum() * 120.0 } else { 0.0 };
                                    }
                                }
                                WbSceneMode::TreeScare => {
                                    if self.wb_scene.tree_jumper_is_wolf {
                                        let launch_x = self.fable.tree_x - 58.0;
                                        if self.wb_scene.sub_phase == 0 {
                                            let dx = launch_x - c.x;
                                            if dx.abs() > 14.0 {
                                                c.vx = dx.signum() * 150.0;
                                            } else {
                                                c.vx = 48.0;
                                                c.vy = -315.0;
                                                c.on_ground = false;
                                                next_sub_phase = 1;
                                                reset_sub_timer = true;
                                            }
                                        } else if self.wb_scene.sub_phase == 1 {
                                            c.x += ((self.fable.tree_x - 16.0) - c.x) * (dt * 6.0).min(1.0);
                                            c.y += ((self.ground_y - 104.0) - c.y) * (dt * 6.0).min(1.0);
                                            c.vx = 0.0;
                                            c.vy = 0.0;
                                            c.on_ground = false;
                                        } else {
                                            c.vx = -175.0;
                                        }
                                    } else {
                                        let dx = (self.fable.tree_x - 62.0) - c.x;
                                        c.vx = if dx.abs() > 16.0 { dx.signum() * 120.0 } else { 0.0 };
                                    }
                                }
                                WbSceneMode::BunnyTease => {
                                    let dx = bunny_x - c.x;
                                    if self.wb_scene.sub_phase == 0 {
                                        c.vx = dx.signum() * 210.0;
                                        if dx.abs() < 64.0 && c.on_ground {
                                            c.vy = -195.0;
                                            c.on_ground = false;
                                            next_sub_phase = 1;
                                            reset_sub_timer = true;
                                        }
                                    } else {
                                        c.vx = 0.0;
                                    }
                                }
                                WbSceneMode::SnowballToss => {
                                    let spot = self.fable.tree_x - 220.0;
                                    let dx = spot - c.x;
                                    c.vx = if dx.abs() > 14.0 { dx.signum() * 130.0 } else { 0.0 };
                                }
                                WbSceneMode::HowlChorus => {
                                    let spot = self.fable.tree_x - 145.0;
                                    let dx = spot - c.x;
                                    c.vx = if dx.abs() > 14.0 { dx.signum() * 120.0 } else { 0.0 };
                                }
                                WbSceneMode::LeapfrogSlide => {
                                    let dx = (bunny_x - 30.0) - c.x;
                                    c.vx = if dx.abs() > 16.0 { dx.signum() * 125.0 } else { 0.0 };
                                }
                            }
                        }
                        c.x = (c.x + c.vx * dt).clamp(self.min_x + 40.0, self.max_x - 40.0);
                        if c.vx.abs() > 2.0 { c.facing = c.vx.signum(); }
                        c.phase += dt * (2.6 + c.vx.abs() * 0.045);
                        let c_ground = if cfg.snow_accumulation {
                            (self.ground_y - (self.taskbar_drift.height_at(c.x) - 8.0).max(0.0) * 0.92).max(self.min_y + 46.0)
                        } else {
                            self.ground_y
                        };
                        if !c.on_ground && !(wb_mode == WbSceneMode::TreeScare && self.wb_scene.tree_jumper_is_wolf && self.wb_scene.sub_phase == 1) {
                            c.vy += 650.0 * dt;
                            c.y += c.vy * dt;
                            if c.y >= c_ground {
                                c.y = c_ground;
                                c.vy = 0.0;
                                c.on_ground = true;
                            }
                        } else if c.on_ground {
                            c.y += (c_ground - c.y) * (dt * 12.0).min(1.0);
                        }
                    }
                    CritterKind::Bunny => {
                        if cursor_in_zone {
                            bunny_burrowed_next = false;
                            let dx = cursor_x - c.x;
                            if c.on_ground && c.cooldown <= 0.0 && dx.abs() > 36.0 {
                                c.vx = dx.signum() * 120.0;
                                c.vy = -165.0;
                                c.on_ground = false;
                                c.cooldown = 0.7;
                            }
                        } else {
                            match wb_mode {
                                WbSceneMode::Chase => {
                                    bunny_burrowed_next = false;
                                    if c.on_ground && c.cooldown <= 0.0 {
                                        let away = c.x - wolf_x;
                                        let mut flee_dir = if away >= 0.0 { 1.0 } else { -1.0 };
                                        if (c.x < self.min_x + 120.0 && flee_dir < 0.0) || (c.x > self.max_x - 120.0 && flee_dir > 0.0) {
                                            flee_dir = -flee_dir;
                                        }
                                        c.vx = flee_dir * 165.0;
                                        c.vy = -175.0;
                                        c.on_ground = false;
                                        c.cooldown = 0.35;
                                    }
                                }
                                WbSceneMode::BurrowSnow => {
                                    if !self.wb_scene.burrower_is_wolf {
                                        let to_snow = self.wb_scene.snow_x - c.x;
                                        if self.wb_scene.sub_phase == 0 {
                                            if to_snow.abs() > 16.0 && c.on_ground {
                                                c.vx = to_snow.signum() * 155.0;
                                                c.vy = -155.0;
                                                c.on_ground = false;
                                            } else if to_snow.abs() <= 16.0 {
                                                c.vx = 0.0;
                                                c.vy = -175.0;
                                                c.on_ground = false;
                                                next_sub_phase = 1;
                                                reset_sub_timer = true;
                                            }
                                        } else if self.wb_scene.sub_phase == 1 && c.on_ground {
                                            bunny_burrowed_next = true;
                                            c.vx = 0.0;
                                            if self.wb_scene.sub_timer > 3.0 {
                                                bunny_burrowed_next = false;
                                                next_sub_phase = 2;
                                                reset_sub_timer = true;
                                                c.vy = -225.0;
                                                c.on_ground = false;
                                            }
                                        }
                                    } else {
                                        bunny_burrowed_next = false;
                                        c.vx = 0.0;
                                    }
                                }
                                WbSceneMode::TreeScare => {
                                    if !self.wb_scene.tree_jumper_is_wolf {
                                        let launch_x = self.fable.tree_x - 52.0;
                                        if self.wb_scene.sub_phase == 0 {
                                            let dx = launch_x - c.x;
                                            if dx.abs() > 14.0 && c.on_ground {
                                                c.vx = dx.signum() * 140.0;
                                                c.vy = -155.0;
                                                c.on_ground = false;
                                            } else if dx.abs() <= 14.0 {
                                                c.vx = 40.0;
                                                c.vy = -325.0;
                                                c.on_ground = false;
                                                next_sub_phase = 1;
                                                reset_sub_timer = true;
                                            }
                                        } else if self.wb_scene.sub_phase == 1 {
                                            c.x += ((self.fable.tree_x - 16.0) - c.x) * (dt * 6.0).min(1.0);
                                            c.y += ((self.ground_y - 104.0) - c.y) * (dt * 6.0).min(1.0);
                                            c.vx = 0.0;
                                            c.vy = 0.0;
                                            c.on_ground = false;
                                        } else if c.on_ground && c.cooldown <= 0.0 {
                                            c.vx = -175.0;
                                            c.vy = -165.0;
                                            c.on_ground = false;
                                            c.cooldown = 0.4;
                                        }
                                    } else {
                                        c.vx = 0.0;
                                    }
                                }
                                WbSceneMode::BunnyTease => {
                                    if self.wb_scene.sub_phase == 1 && (c.x - wolf_x).abs() < 64.0 && c.on_ground {
                                        c.vx = (c.x - wolf_x).signum() * 150.0;
                                        c.vy = -210.0;
                                        c.on_ground = false;
                                    } else {
                                        c.vx = 0.0;
                                    }
                                }
                                WbSceneMode::SnowballToss => {
                                    let spot = self.fable.tree_x - 95.0;
                                    let dx = spot - c.x;
                                    if dx.abs() > 14.0 && c.on_ground {
                                        c.vx = dx.signum() * 125.0;
                                        c.vy = -140.0;
                                        c.on_ground = false;
                                    }
                                }
                                WbSceneMode::HowlChorus => {
                                    let spot = self.fable.tree_x - 95.0;
                                    let dx = spot - c.x;
                                    if dx.abs() > 14.0 && c.on_ground {
                                        c.vx = dx.signum() * 120.0;
                                        c.vy = -135.0;
                                        c.on_ground = false;
                                    }
                                }
                                WbSceneMode::LeapfrogSlide => {
                                    if c.on_ground && c.cooldown <= 0.0 {
                                        let dir = if wolf_x >= c.x { 1.0 } else { -1.0 };
                                        c.vx = dir * 215.0;
                                        c.vy = -245.0;
                                        c.on_ground = false;
                                        c.cooldown = 1.6;
                                    }
                                }
                            }
                        }
                        if c.vx.abs() > 2.0 { c.facing = c.vx.signum(); }
                        c.phase += dt * 3.0;
                        let c_ground = if cfg.snow_accumulation {
                            (self.ground_y - (self.taskbar_drift.height_at(c.x) - 8.0).max(0.0) * 0.92).max(self.min_y + 46.0)
                        } else {
                            self.ground_y
                        };
                        if !c.on_ground && !(wb_mode == WbSceneMode::TreeScare && !self.wb_scene.tree_jumper_is_wolf && self.wb_scene.sub_phase == 1) {
                            c.x = (c.x + c.vx * dt).clamp(self.min_x + 40.0, self.max_x - 40.0);
                            c.vy += 620.0 * dt;
                            c.y += c.vy * dt;
                            if c.y >= c_ground {
                                c.y = c_ground;
                                c.vx = 0.0;
                                c.vy = 0.0;
                                c.on_ground = true;
                            }
                        } else if c.on_ground {
                            c.y += (c_ground - c.y) * (dt * 12.0).min(1.0);
                        }
                    }
                    CritterKind::Owl => {
                        let tx = if cursor_in_zone { cursor_x + (self.time * 1.8).sin() * 64.0 } else { (self.min_x + self.max_x) * 0.45 };
                        let ty = if cursor_in_zone { (cursor_y - 48.0).clamp(self.min_y + 30.0, self.ground_y - 48.0) } else { self.min_y + 72.0 };
                        c.vx = (c.vx + (tx - c.x) * 2.4 * dt) * 0.92;
                        c.vy = (c.vy + (ty - c.y) * 2.4 * dt) * 0.92;
                        c.x += c.vx * dt;
                        c.y += c.vy * dt;
                    }
                }
            }
            self.wb_scene.wolf_burrowed = wolf_burrowed_next;
            self.wb_scene.bunny_burrowed = bunny_burrowed_next;
            self.wb_scene.sub_phase = next_sub_phase;
            if reset_sub_timer {
                self.wb_scene.sub_timer = 0.0;
            }
        }

        let max_snow = self.taskbar_drift.bins.iter().cloned().fold(0.0f32, f32::max);
        let mid_screen_height = (self.ground_y - self.min_y) * 0.48;
        if cfg.snowmen_enabled {
            for sm in &mut self.snowmen {
                let home_x = if sm.is_right { self.max_x - 46.0 } else { self.min_x + 46.0 };
                if cfg.snow_accumulation && !sm.shoveling && max_snow >= mid_screen_height {
                    sm.shoveling = true;
                    sm.returning_home = false;
                }
                if sm.shoveling {
                    if !cfg.snow_accumulation || (max_snow < 22.0 && avg_snow < 14.0) {
                        sm.shoveling = false;
                        sm.returning_home = true;
                    } else {
                        let mut target_x = home_x;
                        let mut best_score = -1.0f32;
                        for (i, &bh) in self.taskbar_drift.bins.iter().enumerate() {
                            if bh < 20.0 { continue; }
                            let bx = self.taskbar_drift.left + (i as f32 + 0.5) * self.taskbar_drift.bin_size;
                            let score = bh - (bx - sm.x).abs() * 0.08;
                            if score > best_score {
                                best_score = score;
                                target_x = bx;
                            }
                        }
                        let dx = target_x - sm.x;
                        if dx.abs() > 6.0 {
                            sm.shovel_dir = dx.signum();
                            sm.x += sm.shovel_dir * (108.0 * dt).min(dx.abs());
                        }
                        sm.shovel_phase += dt * 7.4;
                        let scoop_x = (sm.x + sm.shovel_dir * 24.0).clamp(self.min_x, self.max_x);
                        let scoop_radius = 56.0;
                        let mut cleared = false;
                        for (i, h) in self.taskbar_drift.bins.iter_mut().enumerate() {
                            let bx = self.taskbar_drift.left + (i as f32 + 0.5) * self.taskbar_drift.bin_size;
                            let dist = (bx - scoop_x).abs();
                            if dist < scoop_radius && *h > 6.0 {
                                let falloff = 1.0 - dist / scoop_radius;
                                let carve = (*h - 5.0).min(310.0 * dt * (0.45 + falloff * 0.85));
                                if carve > 0.0 {
                                    *h -= carve;
                                    cleared = true;
                                }
                            }
                        }
                        if cleared && sm.shovel_phase.sin() > 0.72 && self.bursts.len() < 180 {
                            self.bursts.push(SnowBurst {
                                x: scoop_x,
                                y: self.ground_y - 14.0,
                                vx: sm.shovel_dir * 115.0 + rng.gen_range(-40.0..40.0),
                                vy: -145.0 - rng.gen_range(0.0..60.0),
                                radius: rng.gen_range(2.0..3.6),
                                life: 0.85,
                            });
                        }
                    }
                } else if sm.returning_home {
                    let dx = home_x - sm.x;
                    if dx.abs() <= 4.0 {
                        sm.x = home_x;
                        sm.returning_home = false;
                        sm.shovel_dir = if sm.is_right { -1.0 } else { 1.0 };
                    } else {
                        sm.shovel_dir = dx.signum();
                        sm.x += sm.shovel_dir * 115.0 * dt;
                    }
                } else {
                    sm.x = home_x;
                    sm.shovel_dir = if sm.is_right { -1.0 } else { 1.0 };
                }
            }
        }

        let any_shoveling = self.snowmen.iter().any(|sm| sm.shoveling);
        if cfg.snowmen_enabled && cfg.snowballs_enabled && !any_shoveling {
            self.snowball_timer -= dt;
            if self.snowball_timer <= 0.0 {
                self.snowball_timer = rng.gen_range(5.0..10.0);
                self.trigger_snowball();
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
        }

        events
    }
}
`,
  },
  {
    path: 'src/tray.rs',
    title: 'src/tray.rs',
    summary: 'Меню в статусбаре (System Tray) Windows 10 с отдельным включением/отключением снежков и всех функций.',
    language: 'rust',
    content: `use muda::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

use crate::config::{AppConfig, ThemeId};

pub enum TrayCommand {
    ToggleEnabled,
    SetTheme(ThemeId),
    ToggleGarlands,
    ToggleCritters,
    ToggleSnowmen,
    ToggleSnowballs,
    ThrowSnowballNow,
    ClearDrifts,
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
    id_toggle_snowmen: String,
    id_toggle_snowballs: String,
    id_snowball: String,
    id_clear_drifts: String,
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
        let toggle_snowmen = MenuItem::new("Снеговики: Вкл / Выкл", true, None);
        let toggle_snowballs = MenuItem::new("Снежки в экран: Вкл / Выкл", true, None);
        let snowball = MenuItem::new("Бросить снежок в экран сейчас", true, None);
        let clear_drifts = MenuItem::new("Сбросить сугробы", true, None);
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
            &toggle_snowmen,
            &toggle_snowballs,
            &snowball,
            &clear_drifts,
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
            id_toggle_snowmen: toggle_snowmen.id().0.clone(),
            id_toggle_snowballs: toggle_snowballs.id().0.clone(),
            id_snowball: snowball.id().0.clone(),
            id_clear_drifts: clear_drifts.id().0.clone(),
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
            } else if id == &self.id_toggle_snowmen {
                cmds.push(TrayCommand::ToggleSnowmen);
            } else if id == &self.id_toggle_snowballs {
                cmds.push(TrayCommand::ToggleSnowballs);
            } else if id == &self.id_snowball {
                cmds.push(TrayCommand::ThrowSnowballNow);
            } else if id == &self.id_clear_drifts {
                cmds.push(TrayCommand::ClearDrifts);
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

    pub fn play_caw(&self, enabled: bool, volume: f32) {
        if !enabled { return; }
        if let Some(handle) = &self.handle {
            if let Ok(sink) = Sink::try_new(handle) {
                sink.set_volume(volume * 0.22);
                sink.append(SineWave::new(420.0).take_duration(Duration::from_millis(140)));
                sink.append(SineWave::new(340.0).take_duration(Duration::from_millis(160)));
                sink.detach();
            }
        }
    }

    pub fn play_howl(&self, enabled: bool, volume: f32) {
        if !enabled { return; }
        if let Some(handle) = &self.handle {
            if let Ok(sink) = Sink::try_new(handle) {
                sink.set_volume(volume * 0.16);
                sink.append(SineWave::new(240.0).take_duration(Duration::from_millis(160)).fade_in(Duration::from_millis(30)));
                sink.append(SineWave::new(385.0).take_duration(Duration::from_millis(240)));
                sink.append(SineWave::new(325.0).take_duration(Duration::from_millis(220)));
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
    summary: 'Настройки (включая отключение снежков и сугробов на окнах), сохранение в %APPDATA% и автозапуск Windows 10.',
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
    pub snow_accumulation: bool,
    pub garlands_enabled: bool,
    pub critters_enabled: bool,
    pub snowmen_enabled: bool,
    pub snowballs_enabled: bool,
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
            snow_accumulation: true,
            garlands_enabled: true,
            critters_enabled: true,
            snowmen_enabled: true,
            snowballs_enabled: true,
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

Локальное desktop-приложение на Rust для Windows 10, работающее **поверх вашего существующего рабочего стола и открытых окон** с минимальной нагрузкой (~0.5–1.5% CPU благодаря Direct3D11 + Direct2D + DirectComposition).

## Возможности
- Прозрачный клик-сквозной оверлей (\`WS_EX_LAYERED | WS_EX_TRANSPARENT\`) прямо на вашем текущем экране Windows 10.
- Неравномерное накопление снега от ветра на панели задач и верхних краях открытых окон (\`EnumWindows\` + \`DwmGetWindowAttribute\`), а также смахивание сугробов движением мыши.
- Отключаемые снежки в экран, мерцающие гирлянды, игривые зверята у курсора, поддержка нескольких мониторов и управление из статусбара (System Tray).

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
`,
  },
];
