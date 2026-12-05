import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const captionsPath = resolve(process.cwd(), 'video/captions.md');
import { describe, expect, it } from 'vitest';
import { parseCaptions, parity } from '../../server/src/story/captions.js';
import { STORY_STEPS } from '../src/storyWiring.js';
describe('Story wording', () => {
  it('uses the required opening header and has exact caption parity', () => {
    const captions = parseCaptions(readFileSync(captionsPath, 'utf8'));
    expect(captions.opening.header).toBe('Session-aware agent policy');
    expect(parity(captions, { steps: STORY_STEPS.filter((s) => s.type === 'bubble').map((s) => s.key), slides: STORY_STEPS.filter((s) => s.type === 'slide').map((s) => s.key) })).toEqual([]);
  });
  it('labels Mock and session-aware claims honestly', () => {
    const text = readFileSync(captionsPath, 'utf8');
    expect(text).toContain('All Mock calls are simulated');
    expect(text).toContain('UNVERIFIED for Privilege');
    expect(text).not.toContain('Privilege cannot');
  });
});
