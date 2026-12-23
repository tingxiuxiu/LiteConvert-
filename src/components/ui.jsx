import React from 'react';
import Icon from './Icon.jsx';
import { cx } from '../lib/utils.js';

export function Card({ step, icon, title, subtitle, extra, children, className = '' }) {
  return (
    <section className={cx('card', className)}>
      <header className="card__header">
        <div className="card__heading">
          {step ? <span className="card__step">{step}</span> : null}
          {icon ? (
            <span className="card__icon">
              <Icon name={icon} size={20} />
            </span>
          ) : null}
          <div>
            <h2 className="card__title">{title}</h2>
            {subtitle ? <p className="card__subtitle">{subtitle}</p> : null}
          </div>
        </div>
        {extra ? <div className="card__extra">{extra}</div> : null}
      </header>
      <div className="card__body">{children}</div>
    </section>
  );
}

export function Toggle({ checked, onChange, label, description, id }) {
  return (
    <label className="toggle-row" htmlFor={id}>
      <span className="toggle-row__text">
        <span className="toggle-row__label">{label}</span>
        {description ? <span className="toggle-row__desc">{description}</span> : null}
      </span>
      <span className={cx('switch', checked && 'switch--on')}>
        <input
          id={id}
          type="checkbox"
          className="switch__input"
          checked={Boolean(checked)}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="switch__track">
          <span className="switch__thumb" />
        </span>
      </span>
    </label>
  );
}

export function ProgressBar({ value = 0, tone = 'accent', indeterminate = false, className = '' }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={cx('progress', `progress--${tone}`, indeterminate && 'progress--indeterminate', className)}>
      <div className="progress__fill" style={{ width: indeterminate ? '35%' : `${clamped}%` }} />
    </div>
  );
}

export function Badge({ tone = 'neutral', children, icon }) {
  return (
    <span className={cx('badge', `badge--${tone}`)}>
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  );
}

export function EmptyState({ icon = 'folder-open', title, description, action }) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon">
        <Icon name={icon} size={34} strokeWidth={1.4} />
      </div>
      <p className="empty-state__title">{title}</p>
      {description ? <p className="empty-state__desc">{description}</p> : null}
      {action ? <div className="empty-state__action">{action}</div> : null}
    </div>
  );
}

export function IconButton({ icon, label, onClick, variant = 'ghost', danger = false, disabled, active, size = 16 }) {
  return (
    <button
      type="button"
      className={cx('icon-btn', `icon-btn--${variant}`, danger && 'icon-btn--danger', active && 'icon-btn--active')}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}
