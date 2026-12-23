import React from 'react';
import Icon from './Icon.jsx';
import { Card, Toggle } from './ui.jsx';
import { cx } from '../lib/utils.js';

const RESOLUTION_LABELS = { source: '原始', 1080: '1080P', 720: '720P', 480: '480P' };
const LEVEL_LABELS = { high: '高画质', balanced: '均衡', compact: '体积优先' };
const CONFLICTS = [
  { id: 'rename', label: '自动重命名' },
  { id: 'overwrite', label: '直接覆盖' },
  { id: 'skip', label: '跳过已有' }
];

function QualityEditor({ formatDef, value, onChange }) {
  const q = formatDef.quality;
  if (!q || q.type === 'none') {
    return <p className="quality-note">该格式为无损 / 固定参数编码，无需额外设置。</p>;
  }

  if (q.type === 'bitrate') {
    return (
      <div className="quality-group">
        <span className="quality-group__label">音质码率</span>
        <div className="chip-group">
          {q.options.map((br) => (
            <button
              key={br}
              type="button"
              className={cx('chip', Number(value.bitrate) === br && 'chip--active')}
              onClick={() => onChange({ bitrate: br })}
            >
              {br} {q.unit}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (q.type === 'video') {
    return (
      <>
        <div className="quality-group">
          <span className="quality-group__label">分辨率</span>
          <div className="chip-group">
            {q.resolutions.map((r) => (
              <button
                key={r}
                type="button"
                className={cx('chip', String(value.resolution) === String(r) && 'chip--active')}
                onClick={() => onChange({ resolution: r })}
              >
                {RESOLUTION_LABELS[r] || r}
              </button>
            ))}
          </div>
        </div>
        <div className="quality-group">
          <span className="quality-group__label">画质 / 体积</span>
          <div className="chip-group">
            {q.levels.map((lv) => (
              <button
                key={lv}
                type="button"
                className={cx('chip', value.level === lv && 'chip--active')}
                onClick={() => onChange({ level: lv })}
              >
                {LEVEL_LABELS[lv]}
              </button>
            ))}
          </div>
        </div>
      </>
    );
  }

  if (q.type === 'gif') {
    return (
      <>
        <div className="quality-group">
          <span className="quality-group__label">宽度</span>
          <div className="chip-group">
            {q.widths.map((w) => (
              <button
                key={w}
                type="button"
                className={cx('chip', Number(value.width) === w && 'chip--active')}
                onClick={() => onChange({ width: w })}
              >
                {w}px
              </button>
            ))}
          </div>
        </div>
        <div className="quality-group">
          <span className="quality-group__label">帧率</span>
          <div className="chip-group">
            {q.fps.map((f) => (
              <button
                key={f}
                type="button"
                className={cx('chip', Number(value.fps) === f && 'chip--active')}
                onClick={() => onChange({ fps: f })}
              >
                {f} fps
              </button>
            ))}
          </div>
        </div>
      </>
    );
  }

  return null;
}

function FormatGrid({ title, icon, formats, formatId, onSelect }) {
  return (
    <div className="format-group">
      <p className="format-group__title">
        <Icon name={icon} size={15} />
        {title}
      </p>
      <div className="format-grid">
        {formats.map((f) => (
          <button
            key={f.id}
            type="button"
            className={cx('format-tile', formatId === f.id && 'format-tile--active', `format-tile--${f.kind}`)}
            onClick={() => onSelect(f.id)}
            title={f.description}
          >
            <span className="format-tile__label">{f.label}</span>
            <span className="format-tile__ext">.{f.ext}</span>
            {f.badge ? <span className="format-tile__badge">{f.badge}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function FormatPanel(props) {
  const {
    formats,
    formatId,
    onSelectFormat,
    formatOptions,
    onFormatOptionsChange,
    outputDir,
    onPickOutput,
    conflictPolicy,
    onConflictChange,
    autoSave,
    onAutoSaveChange,
    concurrency,
    onConcurrencyChange,
    selectedCount,
    onStart,
    starting
  } = props;

  const current = [...(formats?.audio || []), ...(formats?.video || [])].find((f) => f.id === formatId);

  return (
    <Card step="02" icon="zap" title="输出格式与保存" subtitle="选择目标格式、画质参数与保存位置">
      <FormatGrid title="音乐格式" icon="music" formats={formats?.audio || []} formatId={formatId} onSelect={onSelectFormat} />
      <FormatGrid title="视频格式" icon="film" formats={formats?.video || []} formatId={formatId} onSelect={onSelectFormat} />

      {current ? (
        <div className="quality-editor">
          <p className="quality-editor__desc">
            <Icon name="sparkle" size={14} />
            {current.description}
          </p>
          <QualityEditor formatDef={current} value={formatOptions || {}} onChange={onFormatOptionsChange} />
        </div>
      ) : null}

      <div className="output-block">
        <span className="field__label">
          <Icon name="folderInput" size={14} />
          目标文件夹（转换结果自动保存到这里）
        </span>
        <button type="button" className={cx('output-picker', !outputDir && 'output-picker--empty')} onClick={onPickOutput}>
          <Icon name="folder-open" size={17} />
          <span className="output-picker__text">{outputDir || '点击选择转换后的保存位置…'}</span>
          <span className="btn btn--soft btn--sm output-picker__btn">更改</span>
        </button>

        <div className="quality-group">
          <span className="quality-group__label">同名文件</span>
          <div className="chip-group">
            {CONFLICTS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={cx('chip', conflictPolicy === c.id && 'chip--active')}
                onClick={() => onConflictChange(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div className="quality-group">
          <span className="quality-group__label">同时转换</span>
          <div className="chip-group">
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className={cx('chip chip--num', Number(concurrency) === n && 'chip--active')}
                onClick={() => onConcurrencyChange(n)}
              >
                {n} 个
              </button>
            ))}
          </div>
        </div>

        <Toggle
          id="autosave-toggle"
          checked={autoSave}
          onChange={onAutoSaveChange}
          label="自动保存"
          description="开启后批量结果直接写入目标文件夹；关闭则每个文件单独确认另存位置"
        />
      </div>

      <button type="button" className="start-btn" onClick={onStart} disabled={starting || selectedCount === 0}>
        <span className="start-btn__glow" />
        <Icon name="play" size={19} />
        <span>{starting ? '正在创建转换任务…' : `开始转换${selectedCount ? `（${selectedCount} 个文件）` : ''}`}</span>
        <Icon name="zap" size={16} className="start-btn__bolt" />
      </button>
      {selectedCount === 0 ? <p className="start-hint">请先在上方列表勾选需要转换的文件</p> : null}
    </Card>
  );
}
