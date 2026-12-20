import { useMemo, useRef, useState } from 'react';
import {
  addDays,
  classNames,
  dayDiff,
  eachDay,
  formatDate,
  parseDay,
  taskSpan,
  todayStamp
} from './utils.js';

const STATUSES = ['Not Started', 'In Progress', 'Blocked', 'Under Review', 'On Hold', 'Completed'];
const DAY_WIDTH = 36;
const ACTION_FOR_STATUS = {
  'Not Started': 'Rescheduled',
  'In Progress': 'Progress Update',
  Blocked: 'Waiting on Others',
  'Under Review': 'Needs Review',
  'On Hold': 'Rescheduled',
  Completed: 'Completed'
};

export default function GanttBoard({ tasks, user, onOpen, onUpdate, onComplete }) {
  const [owner, setOwner] = useState('all');
  const [module, setModule] = useState('all');
  const [dragId, setDragId] = useState(null);
  const [overStatus, setOverStatus] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const dragStartX = useRef(0);
  const didDrag = useRef(false);

  const modules = [...new Set(tasks.map((t) => t.module).filter(Boolean))];
  const visible = tasks.filter((task) => {
    const ownerOk = owner === 'all' || task.ownerId === owner;
    const moduleOk = module === 'all' || task.module === module;
    return ownerOk && moduleOk;
  });

  const range = useMemo(() => {
    const today = todayStamp();
    let start = addDays(today, -3);
    let end = addDays(today, 18);
    for (const task of visible) {
      const span = taskSpan(task);
      if (span.start < start) start = addDays(span.start, -1);
      if (span.due > end) end = addDays(span.due, 2);
    }
    return { start, end, days: eachDay(start, end) };
  }, [visible]);

  async function moveStatus(taskId, status) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === status) return;
    setSavingId(taskId);
    try {
      await onUpdate(taskId, {
        status,
        actionType: ACTION_FOR_STATUS[status] || task.actionType
      });
    } finally {
      setSavingId(null);
      setDragId(null);
      setOverStatus(null);
    }
  }

  async function moveDates(task, deltaDays) {
    if (!deltaDays) return;
    const span = taskSpan(task);
    setSavingId(task.id);
    try {
      await onUpdate(task.id, {
        startDate: addDays(span.start, deltaDays),
        dueDate: addDays(span.due, deltaDays)
      });
    } finally {
      setSavingId(null);
    }
  }

  async function handleDrop(status, event) {
    event.preventDefault();
    const taskId = event.dataTransfer.getData('text/plain') || dragId;
    const task = tasks.find((item) => item.id === taskId);
    setOverStatus(null);
    setDragId(null);
    if (!task) return;
    if (task.status !== status) {
      if (status === 'Completed') {
        onComplete?.(task);
        return;
      }
      await moveStatus(task.id, status);
      return;
    }
    const deltaDays = Math.round((event.clientX - dragStartX.current) / DAY_WIDTH);
    await moveDates(task, deltaDays);
  }

  return (
    <div className="stack">
      <div className="card gantt-toolbar">
        <div>
          <div className="tiny">DRAG A BAR INTO ANOTHER STATUS LANE TO UPDATE THE TASK</div>
          <h3>Gantt board</h3>
        </div>
        <div className="filters">
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="all">All owners</option>
            <option value="ali">Ali Abdullah</option>
            <option value="issam">Issam</option>
          </select>
          <select value={module} onChange={(e) => setModule(e.target.value)}>
            <option value="all">All modules</option>
            {modules.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="gantt-shell">
        <div className="gantt-head">
          <div className="gantt-label">Task</div>
          <div className="gantt-track" style={{ width: range.days.length * DAY_WIDTH }}>
            {range.days.map((day) => {
              const date = parseDay(day);
              const weekend = date.getDay() === 0 || date.getDay() === 6;
              return (
                <div
                  key={day}
                  className={classNames('gantt-day', day === todayStamp() && 'today', weekend && 'weekend')}
                  style={{ width: DAY_WIDTH }}
                >
                  <span>{date.toLocaleDateString('en-GB', { day: '2-digit' })}</span>
                  <small>{date.toLocaleDateString('en-GB', { weekday: 'short' })}</small>
                </div>
              );
            })}
          </div>
        </div>

        {STATUSES.map((status) => {
          const laneTasks = visible.filter((task) => task.status === status);
          return (
            <section
              key={status}
              data-status={status}
              className={classNames('gantt-lane', overStatus === status && 'drop', status.replaceAll(' ', ''))}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setOverStatus(status);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setOverStatus((current) => (current === status ? null : current));
              }}
              onDrop={(e) => handleDrop(status, e)}
            >
              <div className="gantt-lane-title">
                <b>{status}</b>
                <span>{laneTasks.length}</span>
              </div>
              {laneTasks.map((task) => {
                const span = taskSpan(task);
                const offset = Math.max(0, dayDiff(range.start, span.start));
                const length = Math.max(1, dayDiff(span.start, span.due) + 1);
                return (
                  <div className="gantt-row" key={task.id}>
                    <button className="gantt-label task-meta" onClick={() => onOpen(task.id)}>
                      <span className="mono">{task.taskId}</span>
                      <b>{task.title}</b>
                      <small>
                        {task.ownerName} · {task.module}
                        {savingId === task.id ? ' · saving' : ''}
                      </small>
                    </button>
                    <div className="gantt-track" style={{ width: range.days.length * DAY_WIDTH }}>
                      {range.days.map((day) => (
                        <div
                          key={day}
                          className={classNames('gantt-cell', day === todayStamp() && 'today')}
                          style={{ width: DAY_WIDTH }}
                        />
                      ))}
                      <button
                        type="button"
                        draggable
                        className={classNames(
                          'gantt-bar',
                          task.priority,
                          task.status.replaceAll(' ', ''),
                          dragId === task.id && 'dragging',
                          task.urgent === 'Yes' && 'urgent'
                        )}
                        style={{ left: offset * DAY_WIDTH, width: length * DAY_WIDTH - 6 }}
                        title={`${task.taskId} · ${formatDate(task.startDate)} → ${formatDate(task.dueDate)}`}
                        onClick={() => {
                          if (!didDrag.current) onOpen(task.id);
                          didDrag.current = false;
                        }}
                        onDragStart={(e) => {
                          didDrag.current = true;
                          dragStartX.current = e.clientX;
                          e.dataTransfer.setData('text/plain', task.id);
                          e.dataTransfer.effectAllowed = 'move';
                          setDragId(task.id);
                        }}
                        onDragEnd={() => {
                          setDragId(null);
                          setOverStatus(null);
                        }}
                      >
                        <span>{task.taskId}</span>
                        <em>{task.title}</em>
                      </button>
                    </div>
                  </div>
                );
              })}
              {!laneTasks.length && <div className="gantt-empty">Drop a task here to mark it {status}</div>}
            </section>
          );
        })}
        {!visible.length && <div className="empty">No tasks on the Gantt board yet. Create a task to schedule it.</div>}
      </div>
      <div className="tiny">
        Bars use start and due dates. Drag sideways to reschedule, or drop onto a status lane to update the task immediately.{' '}
        {formatDate(range.start)} – {formatDate(range.end)}
      </div>
    </div>
  );
}
