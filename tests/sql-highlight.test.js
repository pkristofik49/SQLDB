import { test } from 'node:test';
import assert from 'node:assert/strict';
import { highlightSql } from '../src/sql-highlight.js';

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
      'NUMBER',
      'VARCHAR2',
      'LOOP',
      'IF',
      'EXCEPTION',
      'RAISE',
    ])
      assert.ok(
        html.includes(`<span class="syntax-keyword">${keyword}</span>`),
      );
    assert.ok(html.includes('<span class="syntax-function">PUT_LINE</span>'));
    assert.ok(
      html.includes('<span class="syntax-comment">-- Read a name</span>'),
    );
    assert.ok(html.includes('<span class="syntax-number">100</span>'));
  },
);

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
    assert.ok(
      highlightSql('/* outer /* nested */ SELECT */').startsWith(
        '<span class="syntax-comment">',
      ),
    );
  },
);
