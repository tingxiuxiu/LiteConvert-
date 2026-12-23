import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import SourcePanel from './components/SourcePanel.jsx';
import FileTable from './components/FileTable.jsx';
import FormatPanel from './components/FormatPanel.jsx';
import ConvertPanel from './components/ConvertPanel.jsx';
import EngineModal from './components/EngineModal.jsx';
import { useToast } from './components/Toasts.jsx';
import { defaultOptionsFor, getFormatDef } from './lib/utils.js';
import sharedFormats from '../shared/formats.json';

const hasDesktop = typeof window !== 'undefined' && Boolean(window.api);

export default function App() {
  const toast = useToast();

  const [appInfo, setAppInfo] = useState(null);
  const [settingsReady, setSettingsReady] = useState(false);
  const [theme, setTheme] = useState('dark');
  const [engineOpen, setEngineOpen] = useState(false);
  const [detecting, setDetecting] = useState(false);

  // Source / scanning
  const [sourceDir, setSourceDir] = useState('');
  const [recursive, setRecursive] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(null);
  const [files, setFiles] = useState([]);
  const [scanErrors, setScanErrors] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [metas, setMetas] = useState({});

  // Format / output
  const [formatId, setFormatId] = useState('mp3');
  const [optionsByFormat, setOptionsByFormat] = useState({});
  const [outputDir, setOutputDir] = useState('');
  const [conflictPolicy, setConflictPolicy] = useState('rename');
  const [autoSave, setAutoSave] = useState(true);
  const [concurrency, setConcurrency] = useState(2);

  // Conversion
  const [tasks, setTasks] = useState([]);
  const [summary, setSummary] = useState(null);
  const [starting, setStarting] = useState(false);

  const filesRef = useRef(files);
  filesRef.current = files;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  // ---------- Initial load ----------
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const browserWarnedRef = useRef(false);

  useEffect(() => {
    if (!hasDesktop) {
      // StrictMode may run effects twice in development; warn only once.
      if (!browserWarnedRef.current) {
        browserWarnedRef.current = true;
        toast.error('未检测到 Electron 运行环境', '请使用 npm run dev 或安装打包后的桌面应用');
      }
      return undefined;
    }

    let cancelled = false;

    // Subscribe to main-process events synchronously so no event can be missed.
    const offScan = window.api.onScanProgress((p) => setScanProgress(p));
    const offProbe = window.api.onProbeItem(({ id, meta }) => {
      setMetas((prev) => ({ ...prev, [id]: meta }));
    });
    const offTask = window.api.onTaskUpdate((task) => {
      setTasks((prev) => {
        const idx = prev.findIndex((t) => t.id === task.id);
        if (idx === -1) return [...prev, task];
        const next = [...prev];
        next[idx] = task;
        return next;
      });
    });
    const offDone = window.api.onConversionDone((result) => {
      setSummary(result);
      if (result.failed > 0) {
        toast.warning('转换结束，存在失败任务', `成功 ${result.completed} 个，失败 ${result.failed} 个，请查看队列中的错误日志`);
      } else {
        toast.success('全部转换完成', `共成功转换 ${result.completed} 个文件`);
      }
      window.api.getSettings().then((s) => {
        if (s.notifyWhenDone && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('LiteConvert 转换完成', { body: `成功 ${result.completed} 个，失败 ${result.failed} 个` });
        }
        if (s.openFolderAfterDone && s.outputDir) window.api.openPath(s.outputDir);
      });
    });

    (async () => {
      try {
        const info = await window.api.getAppInfo();
        if (cancelled) return;
        setAppInfo(info);

        const s = await window.api.getSettings();
        if (cancelled) return;
        setSourceDir(s.sourceDir || '');
        setOutputDir(s.outputDir || '');
        setRecursive(s.recursive !== false);
        setFormatId(s.formatId || 'mp3');
        setConflictPolicy(s.conflictPolicy || 'rename');
        setAutoSave(s.autoSave !== false);
        setConcurrency(s.concurrency || 2);
        setTheme(s.theme || 'dark');
        if (s.formatOptions && typeof s.formatOptions === 'object') setOptionsByFormat(s.formatOptions);
        setSettingsReady(true);
      } catch (err) {
        if (!cancelled) toast.error('初始化失败', err?.message || String(err));
      }

      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    })();

    return () => {
      cancelled = true;
      offScan();
      offProbe();
      offTask();
      offDone();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist preferences automatically.
  useEffect(() => {
    if (!settingsReady || !hasDesktop) return;
    const timer = setTimeout(() => {
      window.api.setSettings({
        sourceDir,
        outputDir,
        recursive,
        formatId,
        conflictPolicy,
        autoSave,
        concurrency,
        theme,
        formatOptions: optionsByFormat
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [
    settingsReady,
    sourceDir,
    outputDir,
    recursive,
    formatId,
    conflictPolicy,
    autoSave,
    concurrency,
    theme,
    optionsByFormat
  ]);

  // ---------- Scanning ----------
  const runScan = useCallback(
    async (dir, rec) => {
      if (!hasDesktop || !dir) return;
      setScanning(true);
      setScanProgress({ found: 0, scannedDirs: 0 });
      setFiles([]);
      setSelected(new Set());
      setMetas({});
      setScanErrors([]);
      setQuery('');
      try {
        const result = await window.api.startScan({ dir, recursive: rec });
        setFiles(result.files || []);
        setScanErrors(result.errors || []);
        setSelected(new Set((result.files || []).map((f) => f.id)));
        if ((result.files || []).length === 0) {
          toast.info('未找到媒体文件', '该文件夹（及子文件夹）中没有支持的音乐或视频格式');
        } else {
          toast.success('扫描完成', `找到 ${result.files.length} 个媒体文件，正在读取媒体信息…`);
          window.api.probeMedia(result.files).catch(() => {});
        }
      } catch (err) {
        toast.error('扫描失败', err?.message || String(err));
      } finally {
        setScanning(false);
        setScanProgress(null);
      }
    },
    [toast]
  );

  const handlePickSource = useCallback(async () => {
    const dir = await window.api.pickDirectory({ title: '选择包含音乐 / 视频的文件夹', defaultPath: sourceDir });
    if (dir) {
      setSourceDir(dir);
      runScan(dir, recursive);
    }
  }, [sourceDir, recursive, runScan]);

  const handleToggleRecursive = useCallback(
    (value) => {
      setRecursive(value);
      if (sourceDir) runScan(sourceDir, value);
    },
    [sourceDir, runScan]
  );

  // ---------- Selection ----------
  const toggleFile = useCallback((id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllVisible = useCallback((ids, checked) => {
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });
  }, []);

  const removeSelected = useCallback(() => {
    setFiles((prev) => prev.filter((f) => !selectedRef.current.has(f.id)));
    setSelected(new Set());
  }, []);

  const clearList = useCallback(() => {
    setFiles([]);
    setSelected(new Set());
    setMetas({});
    setScanErrors([]);
  }, []);

  // ---------- Format options ----------
  const formatDef = useMemo(
    () => getFormatDef(appInfo?.formats || sharedFormats, formatId),
    [appInfo, formatId]
  );
  const currentOptions = useMemo(() => {
    return optionsByFormat[formatId] || defaultOptionsFor(formatDef) || {};
  }, [optionsByFormat, formatId, formatDef]);

  const handleFormatOptionsChange = useCallback(
    (patch) => {
      setOptionsByFormat((prev) => ({
        ...prev,
        [formatId]: { ...(prev[formatId] || defaultOptionsFor(formatDef) || {}), ...patch }
      }));
    },
    [formatId, formatDef]
  );

  // ---------- Output ----------
  const handlePickOutput = useCallback(async () => {
    const dir = await window.api.pickDirectory({ title: '选择转换后文件的保存位置', defaultPath: outputDir || sourceDir });
    if (dir) setOutputDir(dir);
  }, [outputDir, sourceDir]);

  // ---------- Conversion ----------
  const tasksByFile = useMemo(() => {
    const map = new Map();
    for (const t of tasks) {
      const existing = map.get(t.fileId);
      if (!existing || (t.startedAt || 0) >= (existing.startedAt || 0)) map.set(t.fileId, t);
    }
    return map;
  }, [tasks]);

  const running = useMemo(() => tasks.some((t) => t.status === 'queued' || t.status === 'converting'), [tasks]);

  const handleStart = useCallback(async () => {
    if (!hasDesktop) return;
    const chosen = filesRef.current.filter((f) => selectedRef.current.has(f.id));
    if (chosen.length === 0) {
      toast.warning('请先选择文件', '扫描后勾选至少一个需要转换的媒体文件');
      return;
    }
    let targetDir = outputDir;
    if (!targetDir) {
      targetDir = await window.api.pickDirectory({ title: '请先选择目标文件夹', defaultPath: sourceDir });
      if (!targetDir) return;
      setOutputDir(targetDir);
    }

    setStarting(true);
    setSummary(null);
    try {
      const result = await window.api.startConversion({
        items: chosen,
        formatId,
        outputDir: targetDir,
        conflictPolicy,
        autoSave,
        options: currentOptions
      });
      const failedValidation = result.validationErrors || [];
      if (failedValidation.length > 0) {
        toast.warning(`${failedValidation.length} 个文件不兼容`, failedValidation[0].reason);
      } else {
        toast.success('转换任务已启动', `${result.tasks.length} 个任务已加入队列，可在下方查看实时进度`);
      }
      setTimeout(() => {
        document.querySelector('.convert-panel-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err) {
      toast.error('无法启动转换', err?.message || String(err));
    } finally {
      setStarting(false);
    }
  }, [outputDir, sourceDir, formatId, conflictPolicy, autoSave, currentOptions, toast]);

  const handleCancel = useCallback((id) => window.api.cancelTask(id), []);
  const handleCancelAll = useCallback(() => window.api.cancelAll(), []);
  const handleClearFinished = useCallback(async () => {
    await window.api.clearFinished();
    setTasks((prev) => prev.filter((t) => !['completed', 'failed', 'cancelled', 'skipped'].includes(t.status)));
    setSummary(null);
  }, []);

  const handleOpenOutput = useCallback(() => {
    if (outputDir) window.api.openPath(outputDir);
  }, [outputDir]);

  const handleReveal = useCallback((p) => window.api.showItemInFolder(p), []);
  const handleOpenFile = useCallback((p) => window.api.openPath(p), []);

  // ---------- Engine modal ----------
  const handleSaveEnginePaths = useCallback(
    async (paths) => {
      await window.api.setSettings(paths);
      setDetecting(true);
      try {
        const info = await window.api.getAppInfo();
        setAppInfo(info);
        toast.success('引擎设置已保存', `FFmpeg：${info.ffmpeg.available ? info.ffmpeg.version : '仍不可用'}`);
        if (info.ffmpeg.available) setEngineOpen(false);
      } finally {
        setDetecting(false);
      }
    },
    [toast]
  );

  const handleRedetect = useCallback(async () => {
    setDetecting(true);
    try {
      const info = await window.api.getAppInfo();
      setAppInfo(info);
      toast.info('已重新检测', info.ffmpeg.available ? `FFmpeg ${info.ffmpeg.version} 可用` : '仍未找到可用的 FFmpeg');
    } finally {
      setDetecting(false);
    }
  }, [toast]);

  const audioCount = files.filter((f) => f.kind === 'audio').length;
  const videoCount = files.filter((f) => f.kind === 'video').length;
  const totalSize = files.reduce((sum, f) => sum + (f.size || 0), 0);

  return (
    <div className="app">
      <div className="bg-scene" aria-hidden="true">
        <span className="bg-orb bg-orb--cyan" />
        <span className="bg-orb bg-orb--violet" />
        <span className="bg-grid" />
      </div>

      <Header
        appInfo={appInfo}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenEngine={() => setEngineOpen(true)}
        onOpenOutput={handleOpenOutput}
        outputDir={outputDir}
      />

      {!hasDesktop ? (
        <div className="web-warning">
          当前为浏览器预览模式，文件选择与 FFmpeg 转换需要在 Electron 桌面环境中运行（npm run dev）。
        </div>
      ) : null}

      <main className="main">
        <div className="layout-grid">
          <SourcePanel
            sourceDir={sourceDir}
            recursive={recursive}
            scanning={scanning}
            scanProgress={scanProgress}
            fileCount={files.length}
            totalSize={totalSize}
            audioCount={audioCount}
            videoCount={videoCount}
            errorCount={scanErrors.length}
            onPickSource={handlePickSource}
            onRescan={() => runScan(sourceDir, recursive)}
            onToggleRecursive={handleToggleRecursive}
          >
            <FileTable
              files={files}
              selected={selected}
              onToggle={toggleFile}
              onToggleAll={toggleAllVisible}
              onRemoveSelected={removeSelected}
              onClear={clearList}
              query={query}
              onQueryChange={setQuery}
              kindFilter={kindFilter}
              onFilterChange={setKindFilter}
              metas={metas}
              probing={files.length > 0 && Object.keys(metas).length < files.length}
              tasksByFile={tasksByFile}
            />
          </SourcePanel>

          <FormatPanel
            formats={appInfo?.formats || sharedFormats}
            formatId={formatId}
            onSelectFormat={setFormatId}
            formatOptions={currentOptions}
            onFormatOptionsChange={handleFormatOptionsChange}
            outputDir={outputDir}
            onPickOutput={handlePickOutput}
            conflictPolicy={conflictPolicy}
            onConflictChange={setConflictPolicy}
            autoSave={autoSave}
            onAutoSaveChange={setAutoSave}
            concurrency={concurrency}
            onConcurrencyChange={setConcurrency}
            selectedCount={selected.size}
            onStart={handleStart}
            starting={starting}
          />
        </div>

        <div className="convert-panel-anchor">
          <ConvertPanel
            tasks={tasks}
            running={running}
            summary={summary}
            outputDir={outputDir}
            onCancel={handleCancel}
            onCancelAll={handleCancelAll}
            onClearFinished={handleClearFinished}
            onOpenOutput={handleOpenOutput}
            onReveal={handleReveal}
            onOpenFile={handleOpenFile}
          />
        </div>
      </main>

      <footer className="footer">
        <span>LiteConvert · Electron + React + FFmpeg</span>
        <span>所有转换均在本地完成，文件不会上传</span>
      </footer>

      <EngineModal
        open={engineOpen}
        onClose={() => setEngineOpen(false)}
        appInfo={appInfo}
        detecting={detecting}
        onSavePaths={handleSaveEnginePaths}
        onRedetect={handleRedetect}
      />
    </div>
  );
}
