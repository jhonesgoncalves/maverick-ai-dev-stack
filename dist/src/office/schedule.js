// When something should happen next. Plain functions over local time, shared by the clock that
// starts flows and the preview that shows the next times.

const minutesOf = time => { const [hour, minute] = String(time).split(':').map(Number); return hour * 60 + minute; };
const inside = (minute, from, to) => (from === to ? true : from < to ? minute >= from && minute < to : minute >= from || minute < to);
/** Whether a moment is one the schedule asks for, to the minute. */
export function isDue(schedule, at) {
  const now = at.getHours() * 60 + at.getMinutes(), days = schedule.days?.length ? schedule.days : [0, 1, 2, 3, 4, 5, 6]; if (!days.includes(at.getDay())) return false;
  if (schedule.every === 'day') return (schedule.times?.length ? schedule.times : ['09:00']).some(time => minutesOf(time) === now);
  if (schedule.from && schedule.to && !inside(now, minutesOf(schedule.from), minutesOf(schedule.to))) return false;
  const step = schedule.every === 'hour' ? 60 : Math.max(5, Number(schedule.minutes) || 30), start = schedule.every === 'hour' ? Number(schedule.minute) || 0 : schedule.from ? minutesOf(schedule.from) : 0;
  return ((now - start) % step + step) % step === 0;
}
const floor = at => { const minute = new Date(at); minute.setSeconds(0, 0); return minute; };
/** The next moments of a schedule after `from`, looking at most two weeks ahead. */
export function nextTimes(schedule, from = new Date(), count = 5) {
  const found = [], at = floor(from); for (let i = 0; i < 14 * 1440 && found.length < count; i++) { at.setMinutes(at.getMinutes() + 1); if (isDue(schedule, at)) found.push(new Date(at)); } return found;
}
/** The last due moment in (since, now], or null: a late timer, or a machine that slept, misses nothing and repeats nothing. */
export function dueSince(schedule, since, now) {
  const at = floor(now), stop = Math.max(floor(since).getTime(), at.getTime() - 26 * 3600e3); for (; at.getTime() > stop; at.setMinutes(at.getMinutes() - 1)) if (isDue(schedule, at)) return new Date(at); return null;
}
