import * as oracle from './oracle/dialect.js';
import * as postgres from './postgres/dialect.js';
import * as sqlite from './sqlite/dialect.js';
export const dialects = Object.freeze({ oracle, postgres, sqlite });
