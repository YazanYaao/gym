export const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
  date.toLocaleString("en-US", { ...options, timeZone: "Asia/Riyadh" });
export const time = (date: Date) => format(date, { hour: "numeric", minute: "2-digit" });
export const dateLabel = (date: Date) =>
  format(date, { weekday: "long", month: "short", day: "numeric", year: "numeric" });
