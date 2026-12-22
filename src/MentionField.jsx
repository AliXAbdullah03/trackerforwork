import { useMemo, useRef, useState } from 'react';
import { classNames } from './utils.js';
import { insertMention, mentionQuery, userMentionNames } from './mentions.js';

export default function MentionField({
  value,
  onChange,
  users,
  placeholder,
  multiline = false,
  label,
  hint = false
}) {
  const fieldRef = useRef(null);
  const [caret, setCaret] = useState(value.length);
  const [open, setOpen] = useState(false);
  const mention = mentionQuery(value, caret);
  const matches = useMemo(() => {
    if (!mention) return [];
    const query = mention.query.trim().toLowerCase();
    return (users || []).filter((user) => {
      if (!query) return true;
      return userMentionNames(user).some((name) => name.toLowerCase().includes(query));
    });
  }, [mention, users]);
  const showing = open && mention && matches.length > 0;

  function syncCaret(event) {
    setCaret(event.target.selectionStart ?? event.target.value.length);
  }

  function choose(user) {
    const field = fieldRef.current;
    const currentCaret = field?.selectionStart ?? caret;
    const active = mentionQuery(value, currentCaret) || mention;
    if (!active) return;
    const next = insertMention(value, currentCaret, active.start, user);
    onChange(next.value);
    setCaret(next.caret);
    setOpen(false);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(next.caret, next.caret);
    });
  }

  function startMention() {
    const field = fieldRef.current;
    const currentCaret = field?.selectionStart ?? value.length;
    const prefix = currentCaret > 0 && !/\s/.test(value[currentCaret - 1]) ? ' @' : '@';
    const next = `${value.slice(0, currentCaret)}${prefix}${value.slice(currentCaret)}`;
    const nextCaret = currentCaret + prefix.length;
    onChange(next);
    setCaret(nextCaret);
    setOpen(true);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  const Field = multiline ? 'textarea' : 'input';

  return (
    <div className="mention-field">
      {label && (
        <div className="mention-label">
          <label>{label}</label>
          <button type="button" className="mention-at" onClick={startMention} title="Mention a user">@</button>
        </div>
      )}
      <Field
        ref={fieldRef}
        value={value}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(event.target.value);
          setCaret(event.target.selectionStart ?? event.target.value.length);
          setOpen(true);
        }}
        onClick={syncCaret}
        onKeyUp={syncCaret}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
      />
      {showing && (
        <div className="mention-menu" role="listbox">
          {matches.map((user) => (
            <button
              type="button"
              role="option"
              key={user.id}
              className={classNames('mention-option', user.id)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(user)}
            >
              <span className={classNames('avatar', user.id)}>{user.initials}</span>
              <span>
                <b>{user.name}</b>
                <small>@{user.username}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {hint && <div className="tiny">Type @ or press @ to send this reminder to a user in the system.</div>}
    </div>
  );
}
