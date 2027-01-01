export const groupOptions = ['program', 'username'];
export const views = ['sessions'];
export const details = ['sessions', 'statement', 'access'];
export const sidLabel = 'SID';
export const hiddenColumns = [];
export const local = true;
export function localRows(states, state, localStates, t) {
  return states
    .filter(
      (s) =>
        s.sessionId &&
        s.profile.type === 'sqlite' &&
        s.profile.filename === state.profile.filename,
    )
    .map((s) => {
      const row = {
        username: s.profile.name,
        status: t('monitor.connected'),
        program: 'SQLDB',
        mode: t(
          s.profile.readOnly ? 'connection.readOnly' : 'monitor.readwrite',
        ),
        database: s.profile.filename,
      };
      localStates.set(row, s);
      return row;
    });
}
