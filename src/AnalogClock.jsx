function pad(value) {
  return String(value).padStart(2, '0');
}

export default function AnalogClock({ now }) {
  const date = new Date(now);
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();
  const hourDeg = (hours % 12) * 30 + minutes * 0.5;
  const minuteDeg = minutes * 6 + seconds * 0.1;
  const secondDeg = seconds * 6;
  const digital = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  const stamp = date.toLocaleString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short'
  });

  return (
    <div className="shift-clock" aria-label={`Shift clock ${digital}`}>
      <div className="analog-face" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => (
          <span key={index} className="analog-tick" style={{ transform: `rotate(${index * 30}deg)` }} />
        ))}
        <span className="analog-hand hour" style={{ transform: `rotate(${hourDeg}deg)` }} />
        <span className="analog-hand minute" style={{ transform: `rotate(${minuteDeg}deg)` }} />
        <span className="analog-hand second" style={{ transform: `rotate(${secondDeg}deg)` }} />
        <span className="analog-pin" />
      </div>
      <div className="shift-clock-readout">
        <span className="tiny">SHIFT CLOCK</span>
        <b>{digital}</b>
        <small>{stamp}</small>
      </div>
    </div>
  );
}
