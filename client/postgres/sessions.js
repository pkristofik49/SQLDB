export const groupOptions = ['program', 'username'];
export const views = ['sessions', 'locks', 'waits'];
export const details = ['sessions', 'process', 'waits', 'statement', 'locks'];
export const sidLabel = 'PID';
export const hiddenColumns = ['serial_no'];
export const login = (profile) => profile.username;
export function filter(names, current) {
  return (row) => row.datname === current.database && names.has(row.username);
}
