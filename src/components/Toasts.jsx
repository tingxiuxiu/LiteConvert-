import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { cx } from '../lib/utils.js';

const ToastContext = createContext(null);

let seq = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback(
    (type, title, message, duration = 4200) => {
      const id = ++seq;
      setToasts((list) => [...list.slice(-4), { id, type, title, message }]);
      if (duration > 0) {
        const timer = setTimeout(() => dismiss(id), duration);
        timers.current.set(id, timer);
      }
      return id;
    },
    [dismiss]
  );

  const api = {
    success: (title, message) => push('success', title, message),
    error: (title, message, duration = 8000) => push('error', title, message, duration),
    warning: (title, message) => push('warning', title, message),
    info: (title, message) => push('info', title, message),
    dismiss
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-stack" role="region" aria-label="通知消息" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={cx('toast', `toast--${toast.type}`)}>
            <span className="toast__icon">
              <Icon
                name={
                  toast.type === 'success'
                    ? 'check-circle'
                    : toast.type === 'error'
                      ? 'alert-circle'
                      : toast.type === 'warning'
                        ? 'alert-triangle'
                        : 'sparkle'
                }
                size={20}
              />
            </span>
            <div className="toast__body">
              <p className="toast__title">{toast.title}</p>
              {toast.message ? <p className="toast__msg">{toast.message}</p> : null}
            </div>
            <button type="button" className="toast__close" onClick={() => dismiss(toast.id)} aria-label="关闭通知">
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast 必须在 ToastProvider 内使用');
  return ctx;
}
