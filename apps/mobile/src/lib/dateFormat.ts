/**
 * Formats an ISO 8601 timestamp as `YYYY-MM-DD | hh:mm:ss AM/PM`.
 */
export function formatDateTimePipe(
  isoString: string,
  timeZone = 'Asia/Manila',
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');
  const minute = get('minute');
  const second = get('second');
  const dayPeriod = get('dayPeriod').toUpperCase();

  return `${year}-${month}-${day} | ${hour}:${minute}:${second} ${dayPeriod}`;
}
