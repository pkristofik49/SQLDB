export const common = {
  objectTypes: ['TABLE', 'VIEW', 'INDEX', 'TRIGGER'],
  credentials: false,
  schemas: false,
  comments: false,
  packages: false,
  proxyUsers: false,
  dbmsOutput: false,
  passwordChange: false,
  sessionBrowser: true,
  recycleBin: false,
  databaseLinks: false,
  utplsql: false,
  objectActions: false,
  cancelQuery: false,
};
export const remote = {
  ...common,
  credentials: true,
  schemas: true,
  comments: true,
  cancelQuery: true,
};
