const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

// Ensure smooth launch on Windows without requiring CLI flags
app.commandLine.appendSwitch('no-sandbox');

let win = null;
let tray = null;
let fgWatcher = null;
let phrasesWin = null;
let alwaysOnTopMode = false;

const DEFAULT_PHRASES = [
  'Опять снег, опять убирать',
  'Что баба-Лена, что я вам завхоз...',
  'Какая техника?...ручной труд облагораживает!',
  'Скоро лето!',
  'Уволюсь нафиг...',
  'Саша, а ты говорил что это мочевой пузырь',
];

let phrasesConfig = {
  freq: 'normal',
  phrases: DEFAULT_PHRASES,
};

function phrasesFilePath() {
  return path.join(app.getPath('userData'), 'phrases.json');
}

function loadPhrasesConfig() {
  try {
    const raw = fs.readFileSync(phrasesFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      phrasesConfig = {
        freq: ['often', 'normal', 'rare', 'off'].includes(parsed.freq) ? parsed.freq : 'normal',
        phrases:
          Array.isArray(parsed.phrases) && parsed.phrases.length > 0
            ? parsed.phrases.map(String).filter((s) => s.trim().length > 0)
            : DEFAULT_PHRASES,
      };
    }
  } catch {
    // use defaults
  }
}

function savePhrasesConfig(cfg) {
  phrasesConfig = {
    freq: ['often', 'normal', 'rare', 'off'].includes(cfg.freq) ? cfg.freq : 'normal',
    phrases:
      Array.isArray(cfg.phrases) && cfg.phrases.length > 0
        ? cfg.phrases.map(String).filter((s) => s.trim().length > 0)
        : DEFAULT_PHRASES,
  };
  try {
    fs.mkdirSync(path.dirname(phrasesFilePath()), { recursive: true });
    fs.writeFileSync(phrasesFilePath(), JSON.stringify(phrasesConfig, null, 2), 'utf8');
  } catch {
    // ignore
  }
  if (win && !win.isDestroyed()) {
    win.webContents.send('overlay-phrases-config', phrasesConfig);
  }
  rebuildTrayMenu();
}

function openPhrasesEditor() {
  if (phrasesWin && !phrasesWin.isDestroyed()) {
    phrasesWin.focus();
    return;
  }
  phrasesWin = new BrowserWindow({
    width: 460,
    height: 410,
    title: 'Фразы снеговика',
    autoHideMenuBar: true,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  phrasesWin.loadFile(path.join(__dirname, 'phrases.html'));
  phrasesWin.on('closed', () => {
    phrasesWin = null;
  });
}
let currentState = {
  enabled: true,
  themeId: 'frosty_midnight',
  snowCapsOnIcons: true,
  garlandsEnabled: true,
  crittersEnabled: true,
  snowmenEnabled: true,
  snowballsEnabled: true,
  soundEnabled: true,
  fpsCap: 60,
};

function createSnowflakeIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const onAxis = x === 7 || x === 8 || y === 7 || y === 8;
      const onDiag = Math.abs(x - y) <= 1 || Math.abs(x + y - 15) <= 1;
      if ((onAxis || onDiag) && x > 1 && x < 14 && y > 1 && y < 14) {
        const i = (y * size + x) * 4;
        // BGRA for nativeImage.createFromBitmap
        buf[i] = 125;     // B
        buf[i + 1] = 210; // G
        buf[i + 2] = 245; // R
        buf[i + 3] = 255; // A
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function sendCmd(type, value) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('overlay-command', { type, value });
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  const st = currentState;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Сказка активна',
      type: 'checkbox',
      checked: !!st.enabled,
      click: () => sendCmd('toggleEnabled'),
    },
    { type: 'separator' },
    {
      label: 'Сугробы и накопление снега',
      type: 'checkbox',
      checked: !!st.snowCapsOnIcons,
      click: () => sendCmd('toggleSnowCaps'),
    },
    {
      label: 'Гирлянды над панелью задач',
      type: 'checkbox',
      checked: !!st.garlandsEnabled,
      click: () => sendCmd('toggleGarlands'),
    },
    {
      label: 'Зверята и ёлка (ёлку можно двигать)',
      type: 'checkbox',
      checked: !!st.crittersEnabled,
      click: () => sendCmd('toggleCritters'),
    },
    {
      label: 'Снеговики с лопатами',
      type: 'checkbox',
      checked: !!st.snowmenEnabled,
      click: () => sendCmd('toggleSnowmen'),
    },
    {
      label: 'Снежки в экран',
      type: 'checkbox',
      checked: !!st.snowballsEnabled,
      click: () => sendCmd('toggleSnowballs'),
    },
    {
      label: 'Звуковые эффекты',
      type: 'checkbox',
      checked: !!st.soundEnabled,
      click: () => sendCmd('toggleSound'),
    },
    { type: 'separator' },
    {
      label: 'Бросить снежок сейчас',
      click: () => sendCmd('throwSnowball'),
    },
    {
      label: 'Сбросить сугробы',
      click: () => sendCmd('clearDrifts'),
    },
    {
      label: 'Праздничный салют',
      click: () => sendCmd('burst'),
    },
    { type: 'separator' },
    {
      label: 'Тема оформления',
      submenu: [
        { label: 'Морозная полночь', type: 'radio', checked: st.themeId === 'frosty_midnight', click: () => sendCmd('setTheme', 'frosty_midnight') },
        { label: 'Уютный очаг', type: 'radio', checked: st.themeId === 'cozy_hearth', click: () => sendCmd('setTheme', 'cozy_hearth') },
        { label: 'Северное сияние', type: 'radio', checked: st.themeId === 'aurora_borealis', click: () => sendCmd('setTheme', 'aurora_borealis') },
        { label: 'Снежный день', type: 'radio', checked: st.themeId === 'crisp_snowfall', click: () => sendCmd('setTheme', 'crisp_snowfall') },
      ],
    },
    {
      label: 'Частота кадров (CPU)',
      submenu: [
        { label: '30 FPS · Минимум CPU', type: 'radio', checked: st.fpsCap <= 30, click: () => sendCmd('setFpsCap', 30) },
        { label: '60 FPS · Плавная', type: 'radio', checked: st.fpsCap > 30, click: () => sendCmd('setFpsCap', 60) },
      ],
    },
    { type: 'separator' },
    {
      label: 'Поверх всех окон',
      type: 'checkbox',
      checked: alwaysOnTopMode,
      click: () => {
        alwaysOnTopMode = !alwaysOnTopMode;
        if (win && !win.isDestroyed()) {
          win.setAlwaysOnTop(alwaysOnTopMode, alwaysOnTopMode ? 'screen-saver' : 'normal');
        }
        rebuildTrayMenu();
      },
    },
    {
      label: 'Частота фраз снеговика',
      submenu: [
        { label: 'Часто (5–9 сек)', type: 'radio', checked: phrasesConfig.freq === 'often', click: () => savePhrasesConfig({ ...phrasesConfig, freq: 'often' }) },
        { label: 'Обычно (12–20 сек)', type: 'radio', checked: phrasesConfig.freq === 'normal', click: () => savePhrasesConfig({ ...phrasesConfig, freq: 'normal' }) },
        { label: 'Редко (25–40 сек)', type: 'radio', checked: phrasesConfig.freq === 'rare', click: () => savePhrasesConfig({ ...phrasesConfig, freq: 'rare' }) },
        { label: 'Выкл (молчит)', type: 'radio', checked: phrasesConfig.freq === 'off', click: () => savePhrasesConfig({ ...phrasesConfig, freq: 'off' }) },
      ],
    },
    {
      label: 'Редактировать фразы снеговика…',
      click: () => openPhrasesEditor(),
    },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(st.enabled ? 'Новогодняя сказка — Включена' : 'Новогодняя сказка — На паузе');
}

function createWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;

  win = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Default: stay BEHIND open windows so apps appear cleanly in front of snow
  win.setAlwaysOnTop(false);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.on('did-finish-load', () => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('overlay-phrases-config', phrasesConfig);
    }
  });

  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  if (fs.existsSync(distIndex)) {
    win.loadFile(distIndex, { query: { overlay: '1' } });
  } else {
    win.loadURL('http://localhost:3000/?overlay=1');
  }
}

function startForegroundWindowWatcher() {
  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class FgWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
}
"@
while ($true) {
  $h = [FgWin]::GetForegroundWindow()
  if ($h -ne [IntPtr]::Zero) {
    $sb = New-Object System.Text.StringBuilder 64
    [void][FgWin]::GetClassName($h, $sb, 64)
    $cls = $sb.ToString()
    if ($cls -ne "Progman" -and $cls -ne "WorkerW" -and $cls -ne "Shell_TrayWnd" -and $cls -ne "Shell_SecondaryTrayWnd") {
      $r = New-Object FgWin+RECT
      if ([FgWin]::GetWindowRect($h, [ref]$r)) {
        $p = [uint32]0
        [void][FgWin]::GetWindowThreadProcessId($h, [ref]$p)
        Write-Output "$($r.L),$($r.T),$($r.R - $r.L),$($r.B - $r.T),$p"
      }
    } else {
      Write-Output "NONE"
    }
  } else {
    Write-Output "NONE"
  }
  Start-Sleep -Milliseconds 400
}
`;
  fgWatcher = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let buf = '';
  fgWatcher.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() || '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || !win || win.isDestroyed()) continue;
      if (line === 'NONE') {
        win.webContents.send('overlay-active-window', null);
        continue;
      }
      const parts = line.split(',').map(Number);
      if (parts.length >= 5 && parts.every(Number.isFinite)) {
        const [wx, wy, ww, wh, wpid] = parts;
        if (wpid === process.pid) continue;
        const wa = screen.getPrimaryDisplay().workArea;
        const rect = { x: wx - wa.x, y: wy - wa.y, width: ww, height: wh };
        if (rect.width > 120 && rect.height > 80) {
          win.webContents.send('overlay-active-window', rect);
        } else {
          win.webContents.send('overlay-active-window', null);
        }
      }
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    loadPhrasesConfig();
    createWindow();
    tray = new Tray(createSnowflakeIcon());
    rebuildTrayMenu();
    startForegroundWindowWatcher();

    ipcMain.handle('phrases-load', () => phrasesConfig);
    ipcMain.handle('phrases-save', (_ev, cfg) => {
      savePhrasesConfig(cfg || {});
      return true;
    });

    ipcMain.on('set-ignore-mouse', (_ev, ignore) => {
      if (win && !win.isDestroyed()) {
        win.setIgnoreMouseEvents(!!ignore, { forward: true });
      }
    });

    ipcMain.on('overlay-state', (_ev, state) => {
      if (state && typeof state === 'object') {
        currentState = { ...currentState, ...state };
        rebuildTrayMenu();
      }
    });

    screen.on('display-metrics-changed', () => {
      if (win && !win.isDestroyed()) {
        const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
        win.setBounds({ x, y, width, height });
      }
    });
  });

  app.on('before-quit', () => {
    if (fgWatcher) {
      try { fgWatcher.kill(); } catch {}
      fgWatcher = null;
    }
  });

  app.on('window-all-closed', () => app.quit());
}
