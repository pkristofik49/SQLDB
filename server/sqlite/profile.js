import { translate } from '../../shared/i18n.js';
import { hierarchyError } from '../connection-hierarchy.js';
export function configure(profile, input, text) {
  if (
    input.createFile === true &&
    (typeof input.filename !== 'string' ||
      !input.filename.trim() ||
      input.filename.trim().length > 2000)
  )
    throw hierarchyError('error.sqliteNewPath');
  profile.filename = text(input.filename, 2000);
  if (!profile.filename) throw new Error(translate('cs', 'error.sqlitePath'));
}
