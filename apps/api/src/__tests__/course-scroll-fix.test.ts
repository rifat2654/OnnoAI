import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Regression guard for the Academy scroll bug (owner report 2026-12-07):
// marking a lesson complete used to re-render the whole course view
// (courseView(id)), which reset the scroll position to the top. The handler
// must update the lesson card + progress line IN PLACE instead.
const here = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(here, '../../public/miniapp/app.js'), 'utf8');

describe('academy mark-done keeps scroll position', () => {
  it('the done handler updates in place and never re-renders the course view', () => {
    const start = appJs.indexOf("querySelectorAll('[data-lesson-done]')");
    expect(start).toBeGreaterThan(-1);
    const handler = appJs.slice(start, start + 1800);
    expect(handler).toContain("getElementById('lesson-card-' + lessonId)");
    expect(handler).toContain("getElementById('courseProgressLine')");
    expect(handler).toContain('b.remove()');
    expect(handler).not.toContain('courseView(id)');
    expect(appJs).not.toContain('setTimeout(() => courseView(id), 2500)');
  });

  it('lesson cards carry the anchors the in-place update needs', () => {
    expect(appJs).toContain('id="lesson-card-${l.id}"');
    expect(appJs).toContain('class="lesson-state-icon"');
    expect(appJs).toContain('id="courseProgressLine"');
  });
});
