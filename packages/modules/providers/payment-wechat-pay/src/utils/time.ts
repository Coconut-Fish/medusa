/**
 * Formats a date the way WeChat Pay's `time_expire` field expects: an RFC 3339
 * timestamp with the server's local UTC offset, e.g.
 * `2026-01-01T09:30:00+08:00`.
 * @param date - The date to format.
 * @returns The formatted timestamp.
 */
export function formatWechatTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0")

  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? "+" : "-"
  const offsetHours = Math.floor(Math.abs(offsetMinutes) / 60)
  const offsetRest = Math.abs(offsetMinutes) % 60
  const offset = `${sign}${pad(offsetHours)}:${pad(offsetRest)}`

  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    offset
  )
}
