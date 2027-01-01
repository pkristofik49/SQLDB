export const ready = (profile) => !!profile.filename.trim();
export const address = (profile) => profile.filename;
export const autoProbe = true;
export async function beforeSave({
  body,
  profile,
  check,
  confirmAction,
  t,
  focus,
}) {
  if (!body.createFile && body.filename !== profile?.filename) {
    const status = await check();
    if (status === 'missing' && !profile) {
      if (
        await confirmAction(
          t('connection.confirmCreate', {
            path: body.filename.trim(),
          }),
          'connection.create',
          false,
        )
      )
        body.createFile = true;
      else {
        focus();
        return false;
      }
    } else if (status !== 'valid') return false;
  }
  return true;
}
export const initialSchema = () => 'main';
