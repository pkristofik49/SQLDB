export const toolbarItems = {
  category: { icon: 'Layers', label: 'connections.category' },
  location: { icon: 'MapPin', label: 'connections.location' },
  view: { icon: 'List', label: 'connections.showList' },
  folders: { icon: 'ChevronsDownUp', label: 'toolbar.collapse' },
  database: { icon: 'Plus', label: 'hierarchy.databaseNew' },
  folder: { icon: 'FolderPlus', label: 'groups.new' },
  pane: { icon: 'ChevronUp', label: 'layout.collapseConnections' },
};

export const defaultToolbar = Object.keys(toolbarItems);

export function isSeparator(key) {
  return typeof key === 'string' && /^separator-[1-9]\d*$/.test(key);
}

export function validToolbar(order) {
  return (
    Array.isArray(order) &&
    new Set(order).size === order.length &&
    order.every((key) => defaultToolbar.includes(key) || isSeparator(key)) &&
    defaultToolbar.every((key) => order.includes(key))
  );
}
