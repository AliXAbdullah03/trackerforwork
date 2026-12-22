import { api } from './api.js';
import { classNames, formatClock } from './utils.js';

export default function FocusDock({ focus, now, run, onOpen }) {
  const running = Boolean(focus);
  const elapsed = running ? formatClock(now - new Date(focus.startedAt).getTime()) : '00:00:00';

  return (
    <div className={classNames('focus-dock', running && 'running')}>
      <button className="focus-dock-time" onClick={onOpen} title="Open focus">
        <span className="tiny">{running ? 'FOCUS RUNNING' : 'FOCUS TIME'}</span>
        <strong>{elapsed}</strong>
        <small>{running ? (focus.intention || 'Focus block') : 'Ready to start'}</small>
      </button>
      {running ? (
        <button className="btn btn-copper" onClick={() => run(() => api.stopFocus({}))}>
          Stop
        </button>
      ) : (
        <button className="btn btn-primary" onClick={() => run(() => api.startFocus({ intention: 'Focus block' }))}>
          Start
        </button>
      )}
    </div>
  );
}
