import React, { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { Badge } from './ui.jsx';

function EngineRow({ title, info }) {
  if (!info) return null;
  return (
    <div className="engine-row">
      <div className="engine-row__head">
        <span className="engine-row__title">{title}</span>
        {info.available ? (
          <Badge tone="success" icon="check-circle">
            可用 · {info.version || '未知版本'}
          </Badge>
        ) : (
          <Badge tone="danger" icon="alert-circle">
            不可用
          </Badge>
        )}
      </div>
      <dl className="engine-row__grid">
        <div>
          <dt>来源</dt>
          <dd>
            {info.source === 'bundled'
              ? '应用内置'
              : info.source === 'system'
                ? '系统 PATH'
                : info.source === 'custom'
                  ? '自定义路径'
                  : '未找到'}
          </dd>
        </div>
        <div className="engine-row__path">
          <dt>路径</dt>
          <dd title={info.path}>{info.path || '—'}</dd>
        </div>
      </dl>
      {!info.available && info.error ? <p className="engine-row__error">{info.error}</p> : null}
    </div>
  );
}

export default function EngineModal({ open, onClose, appInfo, onSavePaths, onRedetect, detecting }) {
  const [ffmpegPath, setFfmpegPath] = useState('');
  const [ffprobePath, setFfprobePath] = useState('');

  useEffect(() => {
    if (open && appInfo) {
      setFfmpegPath(appInfo.ffmpeg?.source === 'custom' ? appInfo.ffmpeg.path : '');
      setFfprobePath(appInfo.ffprobe?.source === 'custom' ? appInfo.ffprobe.path : '');
    }
  }, [open, appInfo]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="FFmpeg 引擎设置">
        <header className="modal__header">
          <div className="modal__title">
            <span className="card__icon">
              <Icon name="settings" size={19} />
            </span>
            <div>
              <h3>转换引擎状态</h3>
              <p>应用优先使用内置 FFmpeg，也支持指定系统中的自定义可执行文件</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={18} />
          </button>
        </header>

        <div className="modal__body">
          <div className="engine-rows">
            <EngineRow title="FFmpeg（转码核心）" info={appInfo?.ffmpeg} />
            <EngineRow title="FFprobe（媒体信息探测）" info={appInfo?.ffprobe} />
          </div>

          <div className="engine-custom">
            <label className="field">
              <span className="field__label">自定义 ffmpeg 可执行文件路径（可选）</span>
              <input
                className="input"
                type="text"
                placeholder="例如 C:\ffmpeg\bin\ffmpeg.exe 或 /usr/bin/ffmpeg"
                value={ffmpegPath}
                onChange={(e) => setFfmpegPath(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">自定义 ffprobe 可执行文件路径（可选）</span>
              <input
                className="input"
                type="text"
                placeholder="例如 C:\ffmpeg\bin\ffprobe.exe 或 /usr/bin/ffprobe"
                value={ffprobePath}
                onChange={(e) => setFfprobePath(e.target.value)}
              />
            </label>
            <p className="engine-tip">
              <Icon name="shield" size={14} />
              留空时自动按「内置 → 系统 PATH」顺序查找。Linux 可通过 <code>sudo apt install ffmpeg</code> 安装。
            </p>
          </div>
        </div>

        <footer className="modal__footer">
          <button type="button" className="btn btn--ghost" onClick={onRedetect} disabled={detecting}>
            <Icon name="refresh" size={16} className={detecting ? 'spin' : ''} />
            重新检测
          </button>
          <div className="modal__footer-right">
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              关闭
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => onSavePaths({ ffmpegPath: ffmpegPath.trim(), ffprobePath: ffprobePath.trim() })}
            >
              <Icon name="check" size={16} />
              保存并检测
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
