import { isSeparator } from './connection-toolbar.js';

export const activityItems = {
  connections: { icon: 'ListTree', label: 'nav.connections', pane: true },
  explorer: { icon: 'Database', label: 'bar.explorer', pane: true },
  projects: { icon: 'FolderOpen', label: 'bar.projects', pane: true },
  files: { icon: 'Files', label: 'projects.files', pane: true },
  locations: { icon: 'FolderTree', label: 'bar.locations', pane: true },
  network: { icon: 'Network', label: 'network.title' },
  sql: { icon: 'History', label: 'nav.history' },
};
const keys = Object.keys(activityItems);
export const defaultActivityBar = { order: keys, hidden: [] };

export function validActivityBar(value) {
  const { order, hidden } = value ?? {};
  return (
    Array.isArray(order) &&
    Array.isArray(hidden) &&
    new Set(order).size === order.length &&
    new Set(hidden).size === hidden.length &&
    keys.every((key) => order.includes(key)) &&
    order.every((key) => keys.includes(key) || isSeparator(key)) &&
    hidden.every((key) => order.includes(key))
  );
}
