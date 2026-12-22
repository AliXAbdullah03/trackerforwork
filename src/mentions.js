export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function userMentionNames(user) {
  return [user.shortName, user.username, user.name].filter(Boolean);
}

export function mentionedUserIds(text, users) {
  const source = String(text || '');
  return (users || [])
    .filter((user) => userMentionNames(user).some((name) => {
      const pattern = new RegExp(`(^|\\s)@${escapeRegExp(name)}(?=\\s|$|[.,!?])`, 'i');
      return pattern.test(source);
    }))
    .map((user) => user.id);
}

export function mentionQuery(value, caret) {
  const before = String(value || '').slice(0, caret);
  const match = before.match(/(^|\s)@([^\s@]*)$/);
  if (!match) return null;
  return {
    start: before.length - match[2].length - 1,
    query: match[2]
  };
}

export function insertMention(value, caret, start, user) {
  const next = `${value.slice(0, start)}@${user.shortName || user.name} ${value.slice(caret)}`;
  return {
    value: next,
    caret: start + (user.shortName || user.name).length + 2
  };
}

export function reminderAudience(reminder, userId, users) {
  if (reminder.userId && reminder.userId !== userId) {
    const person = (users || []).find((item) => item.id === reminder.userId);
    return `To ${person?.shortName || person?.name || 'teammate'}`;
  }
  if (reminder.createdBy && reminder.createdBy !== userId) {
    const person = (users || []).find((item) => item.id === reminder.createdBy);
    return `From ${person?.shortName || reminder.createdByName || 'teammate'}`;
  }
  return '';
}
