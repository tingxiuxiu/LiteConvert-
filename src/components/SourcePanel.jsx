import React from 'react';
import Icon from './Icon.jsx';
import { Card, ProgressBar, Toggle } from './ui.jsx';
import { formatBytes } from '../lib/utils.js';

export default function SourcePanel({
  sourceDir,
  recursive,
  scanning,
  scanProgress,
  fileCount,
  totalSize,
  audioCount,
  videoCount,
  errorCount,
  onPickSource,
  onRescan,
  onToggleRecursive,
  children
}) {
  return (
    <Card
      step="01"
      icon="folder-open"
      title="选择媒体文件夹"
      subtitle="自动递归扫描所有音乐与视频文件"
      extra={
        sourceDir ? (
          <button type="button" className="btn btn--soft btn--sm" onClick={onRescan} disabled={scanning}>
            <Icon name="refresh" size={15} className={scanning ? 'spin' : ''} />
            重新扫描
          </button>
        ) : null
      }
    >
      <button
        type="button"
        className={`source-dropzone ${scanning ? 'source-dropzone--busy' : ''} ${sourceDir ? 'source-dropzone--picked' : ''}`}
        onClick={onPickSource}
        disabled={scanning}
      >
        <span className="source-dropzone__icon">
          <Icon name={sourceDir ? 'folder' : 'folderInput'} size={30} strokeWidth={1.6} />
        </span>
        <span className="source-dropzone__text">
          {sourceDir ? (
            <>
              <span className="source-dropzone__path" title={sourceDir}>
                {sourceDir}
              </span>
              <span className="source-dropzone__hint">点击可更换文件夹</span>
            </>
          ) : (
            <>
              <span className="source-dropzone__path">点击选择要扫描的文件夹</span>
              <span className="source-dropzone__hint">支持音乐 / 视频，可包含多级子目录</span>
            </>
          )}
        </span>
        <span className="btn btn--primary source-dropzone__cta">
          <Icon name="folder-open" size={16} />
          浏览
        </span>
      </button>

      <div className="source-options">
        <Toggle
          id="recursive-toggle"
          checked={recursive}
          onChange={onToggleRecursive}
          label="包含子文件夹"
          description="递归扫描所选目录下的全部层级"
        />
        <div className="source-stats">
          <span className="stat-pill stat-pill--audio">
            <Icon name="music" size={14} />
            音乐 {audioCount}
          </span>
          <span className="stat-pill stat-pill--video">
            <Icon name="film" size={14} />
            视频 {videoCount}
          </span>
          <span className="stat-pill">
            <Icon name="layers" size={14} />
            共 {fileCount} 个
          </span>
          <span className="stat-pill">
            <Icon name="download" size={14} />
            {formatBytes(totalSize)}
          </span>
          {errorCount > 0 ? (
            <span className="stat-pill stat-pill--warn" title="部分目录无法访问，已跳过">
              <Icon name="alert-triangle" size={14} />
              {errorCount} 个目录无权限
            </span>
          ) : null}
        </div>
      </div>

      {scanning ? (
        <div className="scan-progress">
          <div className="scan-progress__meta">
            <span>
              <Icon name="scan" size={14} className="pulse" />
              正在扫描… 已发现 <b>{scanProgress?.found ?? 0}</b> 个媒体文件，遍历 {scanProgress?.scannedDirs ?? 0} 个文件夹
            </span>
          </div>
          <ProgressBar indeterminate />
        </div>
      ) : null}

      {children}
    </Card>
  );
}
