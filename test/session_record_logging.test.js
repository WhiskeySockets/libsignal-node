'use strict';

// Regression test: session lifecycle logging must never print session key material.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const util = require('node:util');
const SessionRecord = require('../src/session_record');

const secret = byte => Buffer.alloc(32, byte);

function makeSession(baseKeyByte) {
    const session = SessionRecord.createEntry();
    session.registrationId = 1234;
    session.currentRatchet = {
        rootKey: secret(0xa1),
        ephemeralKeyPair: { pubKey: secret(0xa2), privKey: secret(0xa3) },
        lastRemoteEphemeralKey: secret(0xa4),
        previousCounter: 0
    };
    session.indexInfo = {
        created: Date.now(),
        used: Date.now(),
        remoteIdentityKey: secret(0xa5),
        baseKey: secret(baseKeyByte),
        baseKeyType: 1,
        closed: -1
    };
    session.addChain(secret(0xa6), {
        chainKey: { counter: 0, key: secret(0xa7) },
        chainType: 1,
        messageKeys: { 0: secret(0xa8) }
    });
    return session;
}

const secretEncodings = [0xa1, 0xa3, 0xa7, 0xa8].flatMap(byte => [
    secret(byte).toString('hex'),
    secret(byte).toString('base64'),
    // util.inspect prints buffers as "<Buffer a1 a1 a1 ...>"
    Array(8).fill(byte.toString(16)).join(' ')
]);

function captureConsole(fn) {
    const lines = [];
    const methods = ['log', 'info', 'warn', 'error', 'debug'];
    const original = methods.map(name => console[name]);
    for (const name of methods) {
        console[name] = (...args) => lines.push(util.format(...args));
    }
    try {
        fn();
    } finally {
        methods.forEach((name, i) => { console[name] = original[i]; });
    }
    return lines.join('\n');
}

function assertNoSecrets(output) {
    for (const encoding of secretEncodings) {
        assert.ok(!output.includes(encoding), `log output contains key material: ${encoding}`);
    }
}

test('opening, closing and pruning sessions does not log key material', () => {
    const output = captureConsole(() => {
        const record = new SessionRecord();
        const session = makeSession(0x01);
        record.setSession(session);
        record.closeSession(session);
        record.closeSession(session); // already closed
        record.openSession(session);
        record.openSession(session); // already open
        record.closeSession(session);
        for (let i = 2; i < 45; i++) {
            const old = makeSession(i);
            old.indexInfo.closed = i;
            record.setSession(old);
        }
        record.removeOldSessions();
    });
    assert.ok(output.length > 0, 'expected lifecycle logging to be captured');
    assertNoSecrets(output);
});

test('inspecting a session entry prints only its base key', () => {
    const session = makeSession(0x01);
    const inspected = util.inspect(session);
    assert.equal(inspected, `<SessionEntry [baseKey=${secret(0x01).toString('base64')}]>`);
    assertNoSecrets(util.format('%o', session) + util.format('%s', session) + inspected);
});
