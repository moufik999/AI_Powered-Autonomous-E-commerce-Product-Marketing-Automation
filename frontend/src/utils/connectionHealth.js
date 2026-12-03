/**
 * Whether the Facebook connection needs a reconnect.
 * 'bad'  = login or a Page token stopped working (reconnect now)
 * 'warn' = login ends within RECONNECT_WARN_DAYS days (reconnect soon)
 * null   = nothing to do. API rate limits never ask for a reconnect.
 */
export const RECONNECT_WARN_DAYS = 7;

export function reconnectLevel(health) {
  const tok = health?.userToken;
  if (!tok) return null;
  if (!tok.valid || (health.pages || []).some((p) => !p.valid)) return 'bad';
  if (tok.daysLeft !== null && tok.daysLeft !== undefined && tok.daysLeft <= RECONNECT_WARN_DAYS) return 'warn';
  // Meta also stops data access 90 days after the last login
  const dataLeft = dataAccessDaysLeft(tok);
  if (dataLeft !== null && dataLeft <= 0) return 'bad';
  if (dataLeft !== null && dataLeft <= RECONNECT_WARN_DAYS) return 'warn';
  return null;
}

export function dataAccessDaysLeft(tok) {
  if (!tok?.dataAccessExpiresAt) return null;
  return Math.max(0, Math.ceil((new Date(tok.dataAccessExpiresAt).getTime() - Date.now()) / 86400000));
}
