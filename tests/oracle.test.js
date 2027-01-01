import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectOracle } from '../server/oracle/connection.js';
import { validateProfile } from '../server/store.js';

const profile = {
  name: 'Oracle test',
  type: 'oracle',
  host: 'db.example.test',
  port: 1521,
  database: 'service',
  username: 'reader',
  readOnly: true,
  ssl: false,
};

test(
  'existing Oracle profiles retain Thin mode and ' +
    'preserve the password ' +
    'exactly',
  async () => {
    const calls = [];
    const driver = {
      initOracleClient() {
        throw new Error('Unexpected initialization');
      },
      async getConnection(options) {
        calls.push(options);
        return 'connection';
      },
    };
    assert.equal(
      await connectOracle(profile, ' pass word ', driver),
      'connection',
    );
    assert.deepEqual(calls, [
      {
        user: 'reader',
        password: ' pass word ',
        connectString: 'tcp://db.example.test:1521/service?connect_timeout=10',
      },
    ]);
    assert.equal(validateProfile(profile).oracleMode, 'thin');
  },
);

test(
  'Thick initializes Oracle Client before making ' +
    'exactly one login ' +
    'attempt',
  async () => {
    const calls = [];
    const driver = {
      initOracleClient(options) {
        calls.push(['init', options]);
      },
      async getConnection(options) {
        calls.push(['connect', options]);
        return 'connection';
      },
    };
    const validated = validateProfile({
      ...profile,
      oracleMode: 'thick',
      oracleClientLibDir: ' C:\\Oracle\\client ',
      password: 'not-persisted',
    });
    assert.equal(validated.password, undefined);
    assert.equal(validated.oracleClientLibDir, 'C:\\Oracle\\client');
    assert.equal(
      await connectOracle(validated, 'secret', driver),
      'connection',
    );
    assert.deepEqual(
      calls.map((c) => c[0]),
      ['init', 'connect'],
    );
    assert.deepEqual(calls[0][1], { libDir: 'C:\\Oracle\\client' });
  },
);

test('Thick supports system library lookup and preserves TCPS', async () => {
  const driver = {
    initOracleClient(options) {
      assert.deepEqual(options, {});
    },
    async getConnection(options) {
      assert.match(options.connectString, /^tcps:\/\//);
      return 'connection';
    },
  };
  assert.equal(
    await connectOracle(
      { ...profile, oracleMode: 'thick', ssl: true },
      'secret',
      driver,
    ),
    'connection',
  );
});

test(
  'missing client returns an actionable error ' +
    'without attempting ' +
    'authentication',
  async () => {
    const driver = {
      initOracleClient() {
        throw new Error('DPI-1047: missing library');
      },
      getConnection() {
        assert.fail('Must not attempt authentication');
      },
    };
    await assert.rejects(
      connectOracle({ ...profile, oracleMode: 'thick' }, 'secret', driver),
      /Oracle Client se nepodařilo načíst.*DPI-1047/,
    );
  },
);

test(
  'NJS-116 gives a Thick mode hint without ' + 'retrying the ' + 'password',
  async () => {
    let attempts = 0;
    const driver = {
      async getConnection() {
        attempts++;
        throw new Error(
          'NJS-116: password verifier type 0x939 is not ' +
            'supported by node-oracledb in Thin ' +
            'mode',
        );
      },
    };
    await assert.rejects(
      connectOracle(profile, 'secret', driver),
      /NJS-116:[\s\S]*Thick/,
    );
    assert.equal(attempts, 1);
    assert.throws(
      () => validateProfile({ ...profile, oracleMode: 'invalid' }),
      /Nepodporovaný režim Oracle/,
    );
  },
);
