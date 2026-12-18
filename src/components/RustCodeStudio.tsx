import React, { useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree } from 'lucide-react';
import { RUST_PROJECT_FILES } from '../rust/rustProjectFiles';
import { downloadRustProjectZip } from '../utils/zipExport';

export const RustCodeStudio: React.FC = () => {
  const [activePath, setActivePath] = useState<string>(RUST_PROJECT_FILES[0].path);
  const [copied, setCopied] = useState(false);

  const activeFile =
    RUST_PROJECT_FILES.find((f) => f.path === activePath) ?? RUST_PROJECT_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in sandboxed iframe fallback
    }
  };

  const handleDownloadZip = () => {
    downloadRustProjectZip(
      'novogodnyaya-skazka-win10-rust.zip',
      RUST_PROJECT_FILES.map((f) => ({
        path: `novogodnyaya-skazka/${f.path}`,
        content: f.content,
      }))
    );
  };

  return (
    <section id="rust-source-section" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-white">
            Нативный проект на Rust для Windows 10
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Direct3D11 + Direct2D + DirectComposition · Прозрачный оверлей поверх рабочего стола и панели задач · ~0.5–1.5% CPU
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadZip}
          className="flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" />
          Скачать готовый Rust-проект (.zip)
        </button>
      </div>

      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-slate-800 bg-[#0b1322] lg:grid-cols-12">
        {/* File Tree Sidebar */}
        <aside className="border-b border-slate-800 bg-[#09101d] p-3 lg:col-span-4 lg:border-b-0 lg:border-r">
          <div className="mb-2.5 flex items-center gap-2 px-2 text-xs font-medium text-slate-400">
            <FolderTree className="h-3.5 w-3.5 text-amber-300" />
            <span>Структура Cargo-проекта</span>
          </div>
          <nav className="space-y-1">
            {RUST_PROJECT_FILES.map((file) => {
              const selected = file.path === activeFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => {
                    setActivePath(file.path);
                    setCopied(false);
                  }}
                  className={`flex w-full flex-col rounded-md px-3 py-2 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-amber-400/12 text-amber-100 border border-amber-300/30'
                      : 'text-slate-300 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2 font-mono-code text-xs font-medium">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-amber-300/80" />
                    {file.title}
                  </span>
                  <span className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-400">
                    {file.summary}
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Code Viewer Pane */}
        <div className="flex flex-col lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-800 bg-[#0d1628] px-4 py-2.5">
            <div className="min-w-0">
              <span className="font-mono-code text-xs font-medium text-slate-200">
                {activeFile.path}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/70 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Скопировано
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Копировать файл
                </>
              )}
            </button>
          </div>
          <pre className="winter-scroll max-h-[460px] overflow-auto p-4 font-mono-code text-[12px] leading-relaxed text-slate-200">
            <code>{activeFile.content}</code>
          </pre>
        </div>
      </div>
    </section>
  );
};
