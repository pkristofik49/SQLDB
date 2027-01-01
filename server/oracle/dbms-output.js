import oracledb from 'oracledb';
import {
  appendOutput,
  emptyOutput,
  outputOptions,
} from '../../shared/oracle/dbms-output.js';

const enable = 'BEGIN DBMS_OUTPUT.DISABLE; DBMS_OUTPUT.ENABLE(NULL); END;';
const fetchLines = 'BEGIN DBMS_OUTPUT.GET_LINES(:lines, :numlines); END;';
const disable = 'BEGIN DBMS_OUTPUT.DISABLE; END;';

// Keep the entire sequence on the same connection in one worker request.
// In particular, never commit the worksheet when reading or clearing output.
export async function withServerOutput(db, activity, execute, options) {
  const { outputBatch: batchSize } = outputOptions(options);
  const output = emptyOutput();
  const run = (sql, binds = {}, inputs = []) =>
    activity.run(sql, inputs, () =>
      db.execute(sql, binds, { autoCommit: false }),
    );
  await run(enable);
  let result, failure;
  try {
    result = await execute();
  } catch (error) {
    failure = error;
  }
  try {
    while (!output.truncated) {
      const { outBinds } = await run(
        fetchLines,
        {
          lines: {
            type: oracledb.STRING,
            dir: oracledb.BIND_OUT,
            maxArraySize: batchSize,
            maxSize: 32767,
          },
          numlines: {
            type: oracledb.NUMBER,
            dir: oracledb.BIND_INOUT,
            val: batchSize,
          },
        },
        { numlines: batchSize },
      );
      const count = outBinds.numlines;
      if (!count) break;
      appendOutput(output, { lines: outBinds.lines.slice(0, count) }, options);
      if (count < batchSize) break;
    }
  } catch (error) {
    // A client must not retry a successful write because GET_LINES failed.
    output.error = error.message;
  } finally {
    try {
      await run(disable);
    } catch (error) {
      output.error ||= error.message;
    }
  }
  if (failure) {
    failure.dbmsOutput = output;
    throw failure;
  }
  return { ...result, dbmsOutput: output };
}
