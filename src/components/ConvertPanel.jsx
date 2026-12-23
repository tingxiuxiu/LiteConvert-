import React, { useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { Card, ProgressBar, EmptyState, Badge } from './ui.jsx';
import { cx, formatBytes, formatDuration, formatEta, formatTime, STATUS_META } from '../lib/utils.js';

function TaskDetailModal({ task, onClose, onReveal, onOpenFile }) {
  const [copied, setCopied] = useState(false);
  if (!task) return null;

  const copyLog = async () => {
    const text = [
      `文件: ${task.name}`,
      `输入: ${task.input}`,
      `输出: ${task.output}`,
      `格式: ${task.formatLabel}`,
      `状态: ${task.status}`,
      task.error ? `\n错误:\n${task.error}` : '',
      task.stderrTail?.length ? `\nFFmpeg 日志:\n${task.stderrTail.join('\n')}` : ''
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal--log" role="dialog" aria-modal="true" aria-label="任务详情与错误日志">
        <header className="modal__header">
          <div className="modal__title">
            <span className={cx('card__icon', `card__icon--${task.status === 'failed' ? 'danger' : 'accent'}`)}>
              <Icon name={STATUS_META[task.status]?.icon || 'terminal'} size={19} />
            </span>
            <div>
              <h3>任务详情</h3>
              <p className="modal__subtitle" title={task.name}>
                {task.name}
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={18} />
          </button>
        </header>

        <div className="modal__body">
          <dl className="detail-grid">
            <div>
              <dt>目标格式</dt>
              <dd>{task.formatLabel}</dd>
            </div>
            <div>
              <dt>当前进度</dt>
              <dd>{Math.round(task.progress)}%</dd>
            </div>
            <div>
              <dt>媒体时长</dt>
              <dd>{formatDuration(task.duration)}</dd>
            </div>
            <div>
              <dt>输出大小</dt>
              <dd>{formatBytes(task.outputSize)}</dd>
            </div>
            <div className="detail-grid__full">
              <dt>输入路径</dt>
              <dd className="detail-path">{task.input}</dd>
            </div>
            <div className="detail-grid__full">
              <dt>输出路径</dt>
              <dd className="detail-path">{task.output}</dd>
            </div>
          </dl>

          {task.error ? (
            <div className="error-box">
              <p className="error-box__title">
                <Icon name="alert-circle" size={16} />
                失败原因
              </p>
              <pre>{task.error}</pre>
            </div>
          ) : null}

          {task.stderrTail?.length ? (
            <div className="log-box">
              <p className="log-box__title">
                <Icon name="terminal" size={15} />
                FFmpeg 最近输出
              </p>
              <pre>{task.stderrTail.join('\n')}</pre>
            </div>
          ) : null}
        </div>

        <footer className="modal__footer">
          <button type="button" className="btn btn--ghost" onClick={copyLog}>
            <Icon name={copied ? 'check' : 'list'} size={15} />
            {copied ? '已复制' : '复制诊断信息'}
          </button>
          <div className="modal__footer-right">
            {task.status === 'completed' ? (
              <>
                <button type="button" className="btn btn--ghost" onClick={() => onReveal(task.output)}>
                  <Icon name="folder" size={15} />
                  在文件夹中显示
                </button>
                <button type="button" className="btn btn--primary" onClick={() => onOpenFile(task.output)}>
                  <Icon name="play" size={15} />
                  打开文件
                </button>
              </>
            ) : (
              <button type="button" className="btn btn--primary" onClick={onClose}>
                关闭
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

function TaskRow({ task, onCancel, onShowDetail, onReveal, onOpenFile }) {
  const status = STATUS_META[task.status] || STATUS_META.queued;
  const active = task.status === 'converting' || task.status === 'queued';
  return (
    <div className={cx('task-row', `task-row--${task.status}`)}>
      <div className="task-row__main">
        <span className={cx('task-row__status', `task-row__status--${status.tone}`)}>
          <Icon name={status.icon} size={16} className={task.status === 'converting' ? 'spin' : ''} />
        </span>
        <div className="task-row__info">
          <p className="task-row__name" title={task.name}>
            {task.name}
            <span className="task-row__arrow">→</span>
            <span className="task-row__format">{task.formatLabel}</span>
          </p>
          <p className="task-row__sub" title={task.output}>
            {task.status === 'converting' ? (
              <>
                <span>{Math.round(task.progress)}%</span>
                {task.speed ? <span className="task-row__dot">·</span> : null}
                {task.speed ? <span>速度 {task.speed}</span> : null}
                {task.etaSeconds ? <span className="task-row__dot">·</span> : null}
                {task.etaSeconds ? <span>{formatEta(task.etaSeconds)}</span> : null}
              </>
            ) : task.status === 'completed' ? (
              <>
                <Icon name="check" size={12} />
                <span>转换完成 {task.endedAt ? `· ${formatTime(task.endedAt)}` : ''}</span>
                {task.outputSize ? <span className="task-row__dot">·</span> : null}
                {task.outputSize ? <span>{formatBytes(task.outputSize)}</span> : null}
              </>
            ) : task.status === 'failed' ? (
              <span className="task-row__err-text">{task.error?.split('\n')[0] || '转换失败，点击查看详情'}</span>
            ) : task.status === 'skipped' ? (
              <span>{task.skipReason || '已跳过'}</span>
            ) : task.status === 'cancelled' ? (
              <span>任务已取消</span>
            ) : (
              <span>等待空闲转换通道…</span>
            )}
          </p>
          {task.status === 'converting' ? <ProgressBar value={task.progress} className="task-row__bar" /> : null}
        </div>
      </div>
      <div className="task-row__actions">
        <button type="button" className="icon-btn" title="查看详情与日志" onClick={() => onShowDetail(task.id)}>
          <Icon name="terminal" size={16} />
        </button>
        {task.status === 'completed' ? (
          <button type="button" className="icon-btn" title="在文件夹中显示" onClick={() => onReveal(task.output)}>
            <Icon name="folder" size={16} />
          </button>
        ) : null}
        {active ? (
          <button type="button" className="icon-btn icon-btn--danger" title="取消任务" onClick={() => onCancel(task.id)}>
            <Icon name="x" size={16} />
          </button>
        ) : null}
        {task.status === 'failed' ? (
          <Badge tone="danger" icon="alert-circle">
            错误
          </Badge>
        ) : null}
      </div>
    </div>
  );
}

export default function ConvertPanel({
  tasks,
  running,
  summary,
  outputDir,
  onCancel,
  onCancelAll,
  onClearFinished,
  onOpenOutput,
  onReveal,
  onOpenFile
}) {
  const [detailId, setDetailId] = useState(null);
  const detailTask = useMemo(() => tasks.find((t) => t.id === detailId) || null, [tasks, detailId]);

  const stats = useMemo(() => {
    const result = { completed: 0, failed: 0, cancelled: 0, skipped: 0, converting: 0, queued: 0 };
    let progressSum = 0;
    for (const t of tasks) {
      result[t.status] = (result[t.status] || 0) + 1;
      progressSum += t.progress || 0;
    }
    result.total = tasks.length;
    result.overall = tasks.length ? progressSum / tasks.length : 0;
    result.finished = result.completed + result.failed + result.cancelled + result.skipped;
    return result;
  }, [tasks]);

  return (
    <Card
      step="03"
      icon="layers"
      title="转换队列"
      subtitle="实时进度、速度、剩余时间与完整错误诊断"
      extra={
        tasks.length > 0 ? (
          <div className="convert-head-actions">
            <button type="button" className="btn btn--soft btn--sm" onClick={onOpenOutput} disabled={!outputDir}>
              <Icon name="folder-open" size={14} />
              打开目标文件夹
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={onClearFinished} disabled={running && stats.finished === 0}>
              <Icon name="trash" size={14} />
              清理已结束
            </button>
            <button type="button" className="btn btn--danger-ghost btn--sm" onClick={onCancelAll} disabled={!running}>
              <Icon name="stop" size={14} />
              全部停止
            </button>
          </div>
        ) : null
      }
    >
      {tasks.length === 0 ? (
        <EmptyState
          icon="zap"
          title="转换任务将在这里展示"
          description="完成前两步后点击「开始转换」，可同时跟踪每个文件的进度、速度与预计剩余时间"
        />
      ) : (
        <>
          <div className="overall">
            <div className="overall__ring">
              <svg viewBox="0 0 84 84" width="84" height="84">
                <circle className="overall__track" cx="42" cy="42" r="36" />
                <circle
                  className="overall__arc"
                  cx="42"
                  cy="42"
                  r="36"
                  strokeDasharray={2 * Math.PI * 36}
                  strokeDashoffset={2 * Math.PI * 36 * (1 - stats.overall / 100)}
                />
              </svg>
              <div className="overall__ring-text">
                <b>{Math.round(stats.overall)}%</b>
                <span>总进度</span>
              </div>
            </div>
            <div className="overall__stats">
              <div className="overall__counts">
                <span className="count-chip count-chip--total">
                  <b>{stats.total}</b> 全部
                </span>
                <span className="count-chip count-chip--success">
                  <b>{stats.completed}</b> 完成
                </span>
                <span className="count-chip count-chip--accent">
                  <b>{stats.converting + stats.queued}</b> 进行 / 排队
                </span>
                <span className="count-chip count-chip--danger">
                  <b>{stats.failed}</b> 失败
                </span>
                <span className="count-chip count-chip--muted">
                  <b>{stats.cancelled + stats.skipped}</b> 取消 / 跳过
                </span>
              </div>
              {running ? (
                <p className="overall__hint">
                  <span className="status-dot status-dot--pulse" />
                  正在使用 FFmpeg 转码，可继续添加任务或取消单个任务
                </p>
              ) : summary ? (
                <div className={cx('result-banner', summary.failed > 0 ? 'result-banner--warn' : 'result-banner--ok')}>
                  <Icon name={summary.failed > 0 ? 'alert-triangle' : 'check-circle'} size={18} />
                  <span>
                    本轮处理结束：成功 <b>{summary.completed}</b> 个
                    {summary.failed ? (
                      <>
                        ，失败 <b>{summary.failed}</b> 个（点击任务右侧日志图标查看原因）
                      </>
                    ) : null}
                    {summary.cancelled + summary.skipped ? `，取消/跳过 ${summary.cancelled + summary.skipped} 个` : null}
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="task-list">
            {tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onCancel={onCancel}
                onShowDetail={setDetailId}
                onReveal={onReveal}
                onOpenFile={onOpenFile}
              />
            ))}
          </div>
        </>
      )}

      <TaskDetailModal task={detailTask} onClose={() => setDetailId(null)} onReveal={onReveal} onOpenFile={onOpenFile} />
    </Card>
  );
}
