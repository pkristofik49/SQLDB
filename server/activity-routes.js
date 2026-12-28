import { translate } from '../shared/i18n.js';

export function registerActivityHistory(app, sessions) {
  const paths = [
    '/api/sessions/:id/activity/history',
    '/api/sessions/:id/activity/groups',
    '/api/sessions/:id/activity/groups/:groupId/runs',
  ];
  app.get(paths, (req, res) => {
    const activity = sessions.getActivity(req.params.id);
    if (!activity) {
      return res.status(410).json({
        error: translate('cs', 'error.activityHistoryExpired'),
      });
    }
    const before =
      req.query.before === undefined ? Infinity : Number(req.query.before);
    const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
    const search = req.query.search ?? '',
      source = req.query.source ?? 'all';
    if (
      (before !== Infinity && (!Number.isSafeInteger(before) || before < 1)) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      typeof search !== 'string' ||
      search.length > 2000 ||
      !['all', 'user', 'internal'].includes(source)
    ) {
      return res.status(400).json({
        error: translate('cs', 'error.activityHistoryFilter'),
      });
    }
    const options = { before, limit, search, source };
    const result = req.params.groupId
      ? activity.runs(req.params.groupId, options)
      : /\/groups\/?$/.test(req.path)
        ? activity.groups(options)
        : activity.history(options);
    if (!result) {
      return res.status(404).json({
        error: translate('cs', 'error.activityGroupMissing'),
      });
    }
    if (req.params.groupId) {
      // The selected group already supplies the SQL text once.
      result.entries = result.entries.map(({ sql, ...entry }) => entry);
    }
    res.json(result);
  });
}
