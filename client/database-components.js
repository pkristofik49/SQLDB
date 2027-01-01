import oracle from './oracle/components/OracleConnectionFields.vue';
import postgres from './postgres/components/PostgresConnectionFields.vue';
import sqlite from './sqlite/components/SqliteConnectionFields.vue';
import oracleMark from './oracle/components/OracleMark.vue';
import postgresMark from './postgres/components/PostgresMark.vue';
import sqliteMark from './sqlite/components/SqliteMark.vue';
export const connectionFields = { oracle, postgres, sqlite };
export const databaseMarks = {
  oracle: oracleMark,
  postgres: postgresMark,
  sqlite: sqliteMark,
};
