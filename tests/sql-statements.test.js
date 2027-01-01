import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  omitOracleEditionClause,
  omitOracleTriggerEnable,
} from '../client/oracle/definition.js';
import {
  splitSqlStatements,
  statementAtCursor,
  statementsFromCursorLine,
} from '../client/sql-statements.js';

const parts = (sql, dialect) =>
  splitSqlStatements(sql, dialect).map((statement) => statement.sql);

test('omit only the final Oracle trigger ENABLE statement', () => {
  const ddl =
    'CREATE TRIGGER T AFTER UPDATE ON X BEGIN\n' +
    "  log('ALTER TRIGGER T ENABLE;');\nEND;";
  for (const end of ['', '\r\n/']) {
    for (const name of ['T', '"APP"."A B"', '"T.X"']) {
      const sql = ddl + end + '\r\n  ALTER TRIGGER ' + name;
      assert.equal(omitOracleTriggerEnable(sql + ' ENABLE;\n'), ddl + end);
      assert.equal(omitOracleTriggerEnable(sql + ' enable'), ddl + end);
      const disabled = sql + ' DISABLE;';
      assert.equal(omitOracleTriggerEnable(disabled), disabled);
    }
  }
  const comment = ddl + '\n-- ALTER TRIGGER T ENABLE;';
  assert.equal(omitOracleTriggerEnable(comment), comment);
});

test('remove only edition clauses in Oracle CREATE headers', () => {
  const body = [
    'VIEW "EDITIONABLE" AS',
    "SELECT 'CREATE EDITIONABLE VIEW v' AS NONEDITIONABLE,",
    "q'[a''b CREATE NONEDITIONABLE VIEW other]' AS txt FROM dual;",
    '-- CREATE NONEDITIONABLE VIEW test',
    "COMMENT ON TABLE v IS 'NONEDITIONABLE';",
  ].join('\n');
  for (const prefix of [
    'CREATE ',
    'create or replace force ',
    'CREATE OR REPLACE /* EDITIONABLE */ NO FORCE ',
    'CREATE OR REPLACE NOFORCE\n  ',
  ]) {
    for (const clause of ['EDITIONABLE', 'noneditionable']) {
      assert.equal(
        omitOracleEditionClause(prefix + clause + '  ' + body),
        prefix + body,
      );
    }
    assert.equal(omitOracleEditionClause(prefix + body), prefix + body);
  }
});

test('remove the edition clause from both package headers', () => {
  const spec = 'PACKAGE p AS PROCEDURE run; END p;\n/\n';
  const body = [
    'PACKAGE BODY p AS',
    'PROCEDURE run IS BEGIN',
    "EXECUTE IMMEDIATE q'[CREATE EDITIONABLE VIEW x AS SELECT 1 FROM dual]';",
    'END; END p;',
  ].join('\n');
  const prefix = 'CREATE OR REPLACE ';
  const ddl = prefix + 'EDITIONABLE ' + spec + prefix + 'EDITIONABLE ' + body;
  assert.equal(omitOracleEditionClause(ddl), prefix + spec + prefix + body);
});

test(
  'ordinary statements split on semicolons while ' +
    'empty or commented text is ' +
    'ignored',
  () => {
    assert.deepEqual(parts(' -- only a comment;\n /* more; */ ; ;'), []);
    assert.deepEqual(parts('SELECT 1;\n\nSELECT 2; -- trailing comment;'), [
      'SELECT 1;',
      'SELECT 2;',
    ]);
    assert.deepEqual(parts('SELECT 1 / 2; SELECT 3'), [
      'SELECT 1 / 2;',
      'SELECT 3',
    ]);
  },
);

test(
  'quoted values, escaped quotes, quoted ' +
    'identifiers and comments do not split ' +
    'statements',
  () => {
    const first =
      "-- comment;\nSELECT 'a;it''s;b', \"semi;colon\", " +
      '`other;name`, [last;name] /* comment; ' +
      '*/;';
    assert.deepEqual(parts(first + '\nSELECT 2;'), [first, 'SELECT 2;']);
    const unfinished = "SELECT 1; SELECT 'unfinished; value";
    assert.deepEqual(parts(unfinished), [
      'SELECT 1;',
      "SELECT 'unfinished; value",
    ]);
  },
);

test(
  'PostgreSQL dollar-quoted functions, tagged ' +
    'strings and E strings remain ' +
    'intact',
  () => {
    const fn =
      'CREATE FUNCTION f() RETURNS void AS $body$ BEGIN RAISE NOTICE ' +
      "'hello;'; END; $body$ LANGUAGE plpgsql;";
    assert.deepEqual(parts(fn + '\nSELECT $$a;b$$; SELECT 2;', 'postgres'), [
      fn,
      'SELECT $$a;b$$;',
      'SELECT 2;',
    ]);
    const escaped = String.raw`SELECT E'hello\';still string'; SELECT 2;`;
    assert.equal(parts(escaped, 'postgres').length, 2);
    assert.deepEqual(
      parts('SELECT 1 /* nested /* ; */ comment; */; SELECT 2;', 'postgres')
        .length,
      2,
    );
    const atomic =
      'CREATE FUNCTION f() RETURNS integer LANGUAGE SQL BEGIN ATOMIC ' +
      'SELECT 1; SELECT 2; END;';
    assert.deepEqual(parts(atomic + ' SELECT 3;', 'postgres'), [
      atomic,
      'SELECT 3;',
    ]);
    assert.deepEqual(parts('BEGIN; SELECT 1; COMMIT;', 'postgres'), [
      'BEGIN;',
      'SELECT 1;',
      'COMMIT;',
    ]);
  },
);

test(
  'Oracle alternative quotes preserve semicolons ' + 'and embedded apostrophes',
  () => {
    const query =
      "SELECT q'[it's;literal]', q'{a;b}', q'(a;b)', q'<a;b>', " +
      "q'!a;b!', nq'[a;b]' FROM dual;";
    assert.deepEqual(parts(query + ' SELECT 2 FROM dual;', 'oracle'), [
      query,
      'SELECT 2 FROM dual;',
    ]);
  },
);

test('Oracle anonymous blocks preserve nested BEGIN, IF, LOOP and CASE', () => {
  const block =
    'DECLARE n NUMBER; BEGIN\n  FOR i IN 1..2 LOOP\n   ' +
    ' IF i=1 THEN n:=CASE WHEN i=1 THEN 1 ELSE 2 ' +
    'END; ELSE BEGIN n:=3; END; END IF;\n  END ' +
    'LOOP;\nEND;';
  assert.deepEqual(parts(block + '\n/\nSELECT 2 FROM dual;', 'oracle'), [
    block,
    'SELECT 2 FROM dual;',
  ]);
  assert.deepEqual(parts('BEGIN NULL; END;\nBEGIN NULL; END;', 'oracle'), [
    'BEGIN NULL; END;',
    'BEGIN NULL; END;',
  ]);
});

test(
  'local PL/SQL routines do not terminate their ' +
    'enclosing declaration ' +
    'block',
  () => {
    const block =
      'DECLARE FUNCTION f RETURN NUMBER IS n NUMBER; ' +
      'BEGIN RETURN 1; END; BEGIN NULL; ' +
      'END;';
    assert.deepEqual(parts(block + ' SELECT 2 FROM dual;', 'oracle'), [
      block,
      'SELECT 2 FROM dual;',
    ]);
    const routine =
      'CREATE OR REPLACE FUNCTION f RETURN NUMBER IS FUNCTION g ' +
      'RETURN NUMBER IS BEGIN RETURN 1; END g; BEGIN RETURN g; END f;';
    assert.deepEqual(parts(routine + '\n/\nSELECT 3 FROM dual;', 'oracle'), [
      routine,
      'SELECT 3 FROM dual;',
    ]);
  },
);

test(
  'Oracle package specifications and bodies ' +
    'include all routine ' +
    'definitions',
  () => {
    const spec =
      'CREATE OR REPLACE PACKAGE p AS PROCEDURE run; ' +
      'FUNCTION f RETURN NUMBER; END ' +
      'p;';
    const body =
      'CREATE OR REPLACE PACKAGE BODY p AS PROCEDURE run IS BEGIN ' +
      'NULL; END run; FUNCTION f RETURN NUMBER IS BEGIN RETURN 1; ' +
      'END f; END p;';
    assert.deepEqual(
      parts(spec + '\n/\n' + body + '\n/\nSELECT 1 FROM dual;', 'oracle'),
      [spec, body, 'SELECT 1 FROM dual;'],
    );
    const typeBody =
      'CREATE TYPE BODY t AS MEMBER FUNCTION f RETURN NUMBER IS ' +
      'BEGIN RETURN 1; END; END;';
    assert.deepEqual(parts(typeBody + '\n/\nSELECT 1 FROM dual;', 'oracle'), [
      typeBody,
      'SELECT 1 FROM dual;',
    ]);
  },
);

test(
  'Oracle compound triggers and inline WITH ' +
    'functions remain single ' +
    'statements',
  () => {
    const trigger =
      'CREATE OR REPLACE TRIGGER t FOR INSERT ON tab COMPOUND ' +
      'TRIGGER BEFORE STATEMENT IS BEGIN NULL; END BEFORE STATEMENT; ' +
      'AFTER EACH ROW IS BEGIN NULL; END AFTER EACH ROW; END;';
    assert.deepEqual(parts(trigger + '\n/\nSELECT 1 FROM dual;', 'oracle'), [
      trigger,
      'SELECT 1 FROM dual;',
    ]);
    const withFn =
      'WITH FUNCTION f RETURN NUMBER IS BEGIN RETURN ' +
      '1; END; SELECT f() FROM ' +
      'dual;';
    assert.deepEqual(parts(withFn + ' SELECT 2 FROM dual;', 'oracle'), [
      withFn,
      'SELECT 2 FROM dual;',
    ]);
  },
);

test(
  'SQLite trigger body is executed as a single ' +
    'real database ' +
    'statement',
  () => {
    const script = [
      'CREATE TABLE notes(value TEXT);',
      'CREATE TABLE audit(value TEXT);',
      'CREATE TRIGGER note_insert AFTER INSERT ON notes BEGIN',
      "  INSERT INTO audit VALUES (CASE WHEN NEW.value='a;b' THEN " +
        "'matched;' ELSE NEW.value END);",
      "  INSERT INTO audit VALUES ('second;row');",
      'END;',
      "INSERT INTO notes VALUES ('a;b');",
      'SELECT * FROM audit;',
    ].join('\n');
    const statements = splitSqlStatements(script, 'sqlite');
    assert.equal(statements.length, 5);
    const db = new DatabaseSync(':memory:');
    try {
      for (const statement of statements.slice(0, -1))
        db.prepare(statement.sql).run();
      assert.deepEqual(
        db
          .prepare(statements.at(-1).sql)
          .all()
          .map((row) => row.value),
        ['matched;', 'second;row'],
      );
    } finally {
      db.close();
    }
  },
);

test(
  'F8 chooses the statement containing the cursor, ' +
    'including multiline ' +
    'SQL',
  () => {
    const source = 'SELECT 1;\n\nSELECT\n  2;\nSELECT 3;';
    assert.equal(
      statementAtCursor(source, source.indexOf('  2') + 2).sql,
      'SELECT\n  2;',
    );
    assert.equal(
      statementAtCursor(source, source.indexOf('\n') + 1).sql,
      'SELECT\n  2;',
    );
    assert.equal(statementAtCursor(source, source.length).sql, 'SELECT 3;');
    assert.equal(statementAtCursor('-- no SQL', 3), null);
    const oracle = 'BEGIN NULL; END;\n/\nSELECT 1 FROM dual;';
    assert.equal(
      statementAtCursor(oracle, oracle.indexOf('/'), 'oracle').sql,
      'BEGIN NULL; END;',
    );
  },
);

test('SQLite trigger SQL can use IF functions and END identifiers', () => {
  const trigger =
    'CREATE TRIGGER t AFTER INSERT ON notes BEGIN INSERT INTO ' +
    "audit VALUES (if(NEW.end='x','a','b')); UPDATE notes SET " +
    "end='y' WHERE 0; END;";
  assert.deepEqual(parts(trigger + ' SELECT 1;', 'sqlite'), [
    trigger,
    'SELECT 1;',
  ]);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE notes(end TEXT); CREATE TABLE audit(value TEXT);');
    db.prepare(trigger).run();
    db.prepare("INSERT INTO notes VALUES ('x')").run();
    assert.equal(db.prepare('SELECT value FROM audit').get().value, 'a');
  } finally {
    db.close();
  }
});

test(
  'F9 starts at the beginning of the cursor line ' +
    'and never includes earlier ' +
    'lines',
  () => {
    const source = 'SELECT 1;\r\n  SELECT 2; SELECT 3;\r\nSELECT 4;';
    const cursor = source.indexOf('SELECT 3') + 3;
    const statements = statementsFromCursorLine(source, cursor);
    assert.deepEqual(
      statements.map((s) => s.sql),
      ['SELECT 2;', 'SELECT 3;', 'SELECT 4;'],
    );
    assert.equal(
      source.slice(statements[0].start, statements[0].end),
      'SELECT 2;',
    );
    assert.deepEqual(statementsFromCursorLine('SELECT 1;\n', 10), []);
    assert.equal(statementsFromCursorLine('\nSELECT 1;', 0).length, 1);
  },
);

test('batch locations skip comments, SQL*Plus slashes and blank lines', () => {
  const source = [
    'SELECT 1 FROM dual;',
    '-- comment',
    'BEGIN',
    '  NULL;',
    'END;',
    '/',
    '/* another comment */',
    'SELECT 1 FROM dual',
    '-- trailing comment',
    '',
  ].join('\n');
  const batch = statementsFromCursorLine(
    source,
    source.indexOf('--'),
    'oracle',
  );
  assert.deepEqual(
    batch.map((s) => s.line),
    [3, 8],
  );
  assert.equal(batch[0].caret, source.indexOf('\n/'));
  assert.equal(batch[1].caret, source.indexOf('\n-- trailing'));
});
