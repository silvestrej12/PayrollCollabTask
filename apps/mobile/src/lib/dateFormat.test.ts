import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatDateTimePipe } from './dateFormat.ts';

describe('formatDateTimePipe', () => {
  it('formats ISO timestamps as YYYY-MM-DD | hh:mm:ss AM/PM', () => {
    const formatted = formatDateTimePipe('2026-12-17T01:20:32+08:00');
    assert.equal(formatted, '2026-12-17 | 01:20:32 AM');
  });

  it('formats afternoon times with PM', () => {
    const formatted = formatDateTimePipe('2026-12-17T18:05:09+08:00');
    assert.equal(formatted, '2026-12-17 | 06:05:09 PM');
  });
});
