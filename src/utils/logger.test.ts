import test from 'node:test';
import assert from 'node:assert/strict';
import { formatLogEntry, logger, setLogSink, type LogEntry } from './logger';

test('logger emits structured entries with levels and context via custom log sink', () => {
  const captured: LogEntry[] = [];
  setLogSink((entry) => captured.push(entry));

  try {
    logger.info('ERP synced', { count: 42 });
    logger.warn('Fallback active');
    logger.error('Sync failed', new Error('timeout'));

    const scoped = logger.withContext('Accounting');
    scoped.debug('Posting journal', 'JV-001');

    assert.equal(captured.length, 4);
    assert.equal(captured[0].level, 'info');
    assert.equal(captured[0].message, 'ERP synced');
    assert.deepEqual(captured[0].args, [{ count: 42 }]);
    assert.equal(captured[1].level, 'warn');
    assert.equal(captured[2].level, 'error');
    assert.equal(captured[3].context, 'Accounting');
    assert.equal(captured[3].level, 'debug');

    const formatted = formatLogEntry(captured[3]);
    assert.match(formatted, /DEBUG \[Accounting\] Posting journal/);
  } finally {
    setLogSink(null);
  }
});
