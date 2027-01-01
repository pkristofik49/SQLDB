import { test } from 'node:test';
import assert from 'node:assert/strict';
import { highlightSql } from '../client/sql-highlight.js';

const plain = (html) =>
  html
    .replace(/<span class="syntax-\w+">|<\/span>/g, '')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

test(
  'PL/SQL definitions highlight control flow, ' +
    'types, built-ins and literals without changing ' +
    'source ' +
    'text',
  () => {
    const sql = `CREATE OR REPLACE PACKAGE BODY example AS
  PROCEDURE work(p_id IN NUMBER) IS
    v_name VARCHAR2(100);
  BEGIN
    -- Read a name
    FOR i IN 1..10 LOOP
      IF p_id IS NOT NULL THEN DBMS_OUTPUT.PUT_LINE('Hello'); END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN RAISE;
  END;
END example;\n/`;
    const html = highlightSql(sql);
    assert.equal(plain(html), sql);
    for (const keyword of [
      'PACKAGE',
      'BODY',
      'PROCEDURE',
      'LOOP',
      'IF',
      'EXCEPTION',
      'RAISE',
    ])
      assert.ok(
        html.includes(`<span class="syntax-keyword">${keyword}</span>`),
      );
    for (const type of ['NUMBER', 'VARCHAR2'])
      assert.ok(html.includes(`<span class="syntax-type">${type}</span>`));
    assert.ok(html.includes('<span class="syntax-function">PUT_LINE</span>'));
    assert.ok(
      html.includes('<span class="syntax-comment">-- Read a name</span>'),
    );
    assert.ok(html.includes('<span class="syntax-number">100</span>'));
  },
);

test('Oracle inquiry directives leave later PL/SQL declarations intact', () => {
  const sql = [
    'CREATE OR REPLACE EDITIONABLE PACKAGE "ISA_PK_CRC" AS',
    '  prog_name CONSTANT isa_error_log.err_prog%type := upper($$plsql_unit);',
    '  prog_user CONSTANT isa_error_log.err_prog%type := ' +
      'substr(prog_name,1,12);',
    '  gold_debug NUMBER(1) := 1;',
    '  PROCEDURE process;',
    'END;',
  ].join('\n');
  for (const dialect of ['oracle', '']) {
    const html = highlightSql(sql, dialect);
    assert.equal(plain(html), sql);
    assert.match(html, /syntax-keyword">\$\$plsql_unit<\/span>/);
    assert.match(html, /prog_user <span class="syntax-keyword">CONSTANT/);
    assert.match(html, /syntax-function">substr<\/span>/);
    assert.match(html, /syntax-type">NUMBER<\/span>/);
    assert.match(html, /syntax-function">process<\/span>/);
  }
});

test('Oracle directives respect comment and string boundaries', () => {
  const sql = [
    "v := $$PLSQL_UNIT || ':' || $$PLSQL_LINE;",
    "$IF $$debug $THEN log('$$literal'); $END",
    '-- $$ignored',
    'END;',
  ].join('\n');
  const html = highlightSql(sql, 'oracle');
  assert.equal(plain(html), sql);
  for (const name of ['PLSQL_UNIT', 'PLSQL_LINE', 'debug']) {
    assert.ok(
      html.includes('<span class="syntax-keyword">$$' + name + '</span>'),
    );
  }
  assert.match(html, /syntax-string">&#39;\$\$literal&#39;<\/span>/);
  assert.match(html, /syntax-comment">-- \$\$ignored<\/span>/);
  assert.match(html, /syntax-keyword">END<\/span>/);
});

test('PostgreSQL dollar quotes still protect their contents', () => {
  for (const literal of ['$$plsql_unit; SELECT$$', '$tag$BEGIN; END$tag$']) {
    const sql = 'SELECT ' + literal + ' AS code;';
    const html = highlightSql(sql, 'postgres');
    assert.equal(plain(html), sql);
    assert.ok(
      html.includes('<span class="syntax-string">' + literal + '</span>'),
    );
    assert.match(html, /syntax-keyword">AS<\/span>/);
  }
  assert.match(
    highlightSql('SELECT $$plsql_unit; END', 'postgres'),
    /syntax-string">\$\$plsql_unit; END<\/span>/,
  );
});

test('routine names stand out from keywords, types and parameters', () => {
  const sql = 'PROCEDURE REMOVE(num_log IN NUMBER) ;';
  assert.equal(
    highlightSql(sql),
    [
      '<span class="syntax-keyword">PROCEDURE</span> ',
      '<span class="syntax-function">REMOVE</span>',
      '<span class="syntax-operator">(</span>num_log ',
      '<span class="syntax-keyword">IN</span> ',
      '<span class="syntax-type">NUMBER</span>',
      '<span class="syntax-operator">)</span> ',
      '<span class="syntax-operator">;</span>',
    ].join(''),
  );
  const header = 'function /* note */ "APP" . "Get<item>" return varchar2';
  const html = highlightSql(header);
  assert.equal(plain(html), header);
  assert.match(html, /syntax-function">&quot;Get&lt;item&gt;&quot;<\/span>/);
  assert.match(html, /syntax-type">varchar2<\/span>/);
  assert.doesNotMatch(
    highlightSql("SELECT 'PROCEDURE REMOVE'; -- FUNCTION x"),
    /syntax-function/,
  );
});

test('operators stay outside comments, strings and decimals', () => {
  const sql = "x := 12.5 || q'[;:=,<>]'; -- , = < >";
  const html = highlightSql(sql);
  assert.equal(plain(html), sql);
  const ops = [...html.matchAll(/class="syntax-operator">([^<]+)/g)];
  assert.equal(ops.map((match) => match[1]).join(''), ':=||;');
  assert.ok(html.includes('<span class="syntax-number">12.5</span>'));
});

test(
  'Oracle alternative quotes keep apostrophes, ' +
    'comments and keywords inside one string ' +
    'token',
  () => {
    for (const literal of [
      "q'[don't SELECT -- comment]'",
      "Q'{BEGIN ' END}'",
      "nq'<IF x < 42 THEN>'",
      "q'!it's a string!'",
      "'two '' quotes'",
      '"quoted""name"',
    ]) {
      const sql = `BEGIN value := ${literal}; END;`,
        html = highlightSql(sql);
      assert.equal(plain(html), sql);
      const strings = [
        ...html.matchAll(/<span class="syntax-string">([\s\S]*?)<\/span>/g),
      ];
      assert.equal(strings.length, 1);
      assert.equal(plain(strings[0][0]), literal);
    }
  },
);

test(
  'database source is always escaped, including ' +
    'markup inside literals and ' +
    'comments',
  () => {
    const sql =
      '-- <img src=x onerror=alert(1)>\r\nBEGIN value := ' +
      'q\'[<script>alert("x")</script>&lt;]\'; IF 1 < 2 ' +
      'THEN NULL; END IF; ' +
      'END;';
    const html = highlightSql(sql);
    assert.equal(plain(html), sql);
    assert.doesNotMatch(html, /<(?:img|script)\b/i);
    assert.ok(html.includes('&lt;script&gt;'));
  },
);

test('PL/SQL highlighting resumes after a block ending with /**/', () => {
  const comment = '/*\nbegin\n  null;\nend;\n/**/';
  const sql = comment + '\nreturn o_ret;\nend;\nfunction get_sap_export';
  for (const dialect of ['oracle', 'sqlite', '']) {
    const html = highlightSql(sql, dialect);
    assert.equal(plain(html), sql);
    assert.ok(
      html.startsWith(`<span class="syntax-comment">${comment}</span>`),
    );
    assert.ok(html.includes('<span class="syntax-keyword">return</span>'));
    assert.ok(
      html.endsWith('<span class="syntax-function">get_sap_export</span>'),
    );
  }
});

test('PostgreSQL still highlights nested comments as a single block', () => {
  const comment = '/* outer /**/ SELECT */';
  assert.equal(
    highlightSql(comment + ' SELECT', 'postgres'),
    `<span class="syntax-comment">${comment}</span> ` +
      '<span class="syntax-keyword">SELECT</span>',
  );
});

test(
  'editor handles unfinished tokens, nested ' +
    'comments, Unicode and PostgreSQL dollar ' +
    'literals',
  () => {
    for (const sql of [
      '',
      "BEGIN v := q'[unfinished '",
      '/* outer /* nested */ SELECT */ SELECT 1e-3;',
      "SELECT $$BEGIN ' -- literal$$;",
      'SELECT číslo, "Název" FROM tabulka;',
      "SELECT 'unfinished",
      '-- unfinished',
    ])
      assert.equal(plain(highlightSql(sql)), sql);
    assert.equal(highlightSql(undefined), '');
  },
);
