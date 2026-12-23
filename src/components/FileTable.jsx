import React, { useMemo } from 'react';
import Icon from './Icon.jsx';
import { EmptyState, ProgressBar } from './ui.jsx';
import { cx, formatBytes, formatDuration, STATUS_META } from '../lib/utils.js';

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'audio', label: '音乐' },
  { id: 'video', label: '视频' }
];

export default function FileTable({
  files,
  selected,
  onToggle,
  onToggleAll,
  onRemoveSelected,
  onClear,
  query,
  onQueryChange,
  kindFilter,
  onFilterChange,
  metas,
  probing,
  tasksByFile
}) {
  const visibleFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files.filter((f) => {
      if (kindFilter !== 'all' && f.kind !== kindFilter) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.dir.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, query, kindFilter]);

  const visibleIds = visibleFiles.map((f) => f.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const selectedVisibleCount = visibleIds.filter((id) => selected.has(id)).length;

  if (files.length === 0) {
    return (
      <EmptyState
        icon="scan"
        title="尚未发现媒体文件"
        description="选择一个包含 MP3、WAV、FLAC、MP4、MKV、MOV 等格式的文件夹，应用会自动完成扫描"
      />
    );
  }

  return (
    <div className="file-table">
      <div className="file-table__toolbar">
        <div className="segmented">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={cx('segmented__item', kindFilter === f.id && 'segmented__item--active')}
              onClick={() => onFilterChange(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <label className="search-box">
          <Icon name="scan" size={15} />
          <input
            type="text"
            placeholder="搜索文件名或路径…"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
          />
          {query ? (
            <button type="button" className="search-box__clear" onClick={() => onQueryChange('')} aria-label="清空搜索">
              <Icon name="x" size={13} />
            </button>
          ) : null}
        </label>

        <div className="file-table__tools">
          <span className="file-table__selected-count">
            已选 <b>{selected.size}</b> / {files.length}
          </span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onRemoveSelected} disabled={selected.size === 0}>
            <Icon name="trash" size={14} />
            移除所选
          </button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClear}>
            清空列表
          </button>
        </div>
      </div>

      <div className="file-table__head">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            ref={(el) => {
              if (el) el.indeterminate = !allVisibleSelected && selectedVisibleCount > 0;
            }}
            onChange={(e) => onToggleAll(visibleIds, e.target.checked)}
          />
          <span className="checkbox__box" />
        </label>
        <span className="col-name">文件名 / 所在目录</span>
        <span className="col-codec">编码信息</span>
        <span className="col-duration">时长</span>
        <span className="col-size">大小</span>
        <span className="col-status">转换状态</span>
      </div>

      <div className="file-table__body">
        {visibleFiles.length === 0 ? (
          <p className="file-table__no-match">没有匹配「{query}」的文件</p>
        ) : (
          visibleFiles.map((file) => {
            const meta = metas[file.id];
            const task = tasksByFile?.get(file.id);
            const status = task ? STATUS_META[task.status] : null;
            const checked = selected.has(file.id);
            return (
              <div key={file.id} className={cx('file-row', checked && 'file-row--selected', task && `file-row--${task.status}`)}>
                <label className="checkbox">
                  <input type="checkbox" checked={checked} onChange={() => onToggle(file.id)} />
                  <span className="checkbox__box" />
                </label>

                <span className={cx('file-kind-icon', `file-kind-icon--${file.kind}`)}>
                  <Icon name={file.kind === 'audio' ? 'music' : 'film'} size={17} />
                </span>

                <span className="col-name file-name-cell">
                  <span className="file-name" title={file.name}>
                    {file.name}
                  </span>
                  <span className="file-dir" title={file.dir}>
                    {file.dir}
                  </span>
                </span>

                <span className="col-codec codec-cell">
                  {meta?.ok ? (
                    <>
                      {meta.video ? (
                        <span className="codec-tag">
                          {meta.video.codec?.toUpperCase()}
                          {meta.video.width ? ` · ${meta.video.width}×${meta.video.height}` : ''}
                        </span>
                      ) : null}
                      {meta.audio ? (
                        <span className="codec-tag codec-tag--audio">
                          {meta.audio.codec?.toUpperCase()}
                          {meta.audio.sampleRate ? ` · ${(meta.audio.sampleRate / 1000).toFixed(1)}kHz` : ''}
                        </span>
                      ) : null}
                    </>
                  ) : meta && !meta.ok ? (
                    <span className="codec-tag codec-tag--unknown" title={meta.error}>
                      无法探测
                    </span>
                  ) : (
                    <span className="codec-loading">{probing ? '探测中…' : '—'}</span>
                  )}
                </span>

                <span className="col-duration">{meta?.ok ? formatDuration(meta.duration) : '--:--'}</span>
                <span className="col-size">{formatBytes(file.size)}</span>

                <span className="col-status">
                  {task && status ? (
                    <span className={cx('row-status', `row-status--${status.tone}`)} title={task.error || ''}>
                      <Icon
                        name={status.icon}
                        size={14}
                        className={task.status === 'converting' ? 'spin' : ''}
                      />
                      {status.label}
                      {task.status === 'converting' ? <b>{Math.round(task.progress)}%</b> : null}
                    </span>
                  ) : (
                    <span className="row-status row-status--idle">待转换</span>
                  )}
                  {task?.status === 'converting' ? (
                    <ProgressBar value={task.progress} className="file-row__progress" />
                  ) : null}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
