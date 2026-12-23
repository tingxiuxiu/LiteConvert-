import React from 'react';
import Icon from './Icon.jsx';
import { cx } from '../lib/utils.js';

export default function Header({ appInfo, theme, onToggleTheme, onOpenEngine, onOpenOutput, outputDir }) {
  const ffmpeg = appInfo?.ffmpeg;
  const ready = Boolean(ffmpeg?.available);

  return (
    <header className="header">
      <div className="header__brand">
        <div className="header__logo">
          <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="logoGrad" x1="0" y1="0" x2="32" y2="32">
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="55%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#a855f7" />
              </linearGradient>
            </defs>
            <path
              d="M6 11.5v9M11 8v16M16 12v8M21 6.5v19M26 10v12"
              stroke="url(#logoGrad)"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div className="header__name">
          <h1>
            LiteConvert
            <span className="header__version">v{appInfo?.appVersion || '1.0.0'}</span>
          </h1>
          <p>现代跨平台音视频批量格式转换 · Powered by FFmpeg</p>
        </div>
      </div>

      <div className="header__actions">
        {outputDir ? (
          <button type="button" className="header__chip header__chip--path" onClick={onOpenOutput} title={outputDir}>
            <Icon name="folder" size={15} />
            <span className="header__chip-text">{outputDir}</span>
            <Icon name="external" size={13} />
          </button>
        ) : null}

        <button
          type="button"
          className={cx('header__chip', ready ? 'header__chip--ok' : 'header__chip--bad')}
          onClick={onOpenEngine}
          title="查看 FFmpeg 引擎状态"
        >
          <span className="status-dot" />
          <Icon name="zap" size={14} />
          <span>{ready ? `FFmpeg ${ffmpeg?.version || '就绪'}` : 'FFmpeg 未就绪'}</span>
          <Icon name="settings" size={13} />
        </button>

        <button
          type="button"
          className="header__theme"
          onClick={onToggleTheme}
          title={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          aria-label="切换主题"
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
        </button>
      </div>
    </header>
  );
}
