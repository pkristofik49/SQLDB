import { isOracleTns, validTnsAlias } from '../../shared/oracle/settings.js';
import * as network from '../network-connection.js';
export const initialSchema = network.initialSchema;
export function ready(p) {
  if (isOracleTns(p)) return validTnsAlias(p.oracleTnsAlias.trim());
  return network.ready(p);
}
export function address(profile) {
  if (isOracleTns(profile)) return `TNS: ${profile.oracleTnsAlias}`;
  return network.address(profile);
}
export async function proxyChanges({
  schemas,
  proxies,
  schemaNames,
  t,
  confirmAction,
}) {
  const selected = new Set(schemas);
  if (schemas.length !== selected.size)
    throw new Error(t('hierarchy.duplicateProxy'));
  const add = schemas.filter((name) => !schemaNames.has(name));
  const remove = proxies
    .filter((proxy) => !selected.has(proxy.proxySchema))
    .map(({ id, proxySchema }) => ({ id, schema: proxySchema }));
  if (remove.length) {
    const names = remove.map((item) => item.schema).join('\n');
    if (
      !(await confirmAction(t('hierarchy.removeSchemas', { schemas: names })))
    )
      return false;
  }
  if (add.length || remove.length) return { add, remove };
}
