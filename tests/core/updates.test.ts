import { describe, expect, it } from 'vitest';
import { checkForUpdate, compareVersions, RELEASES_API, RELEASES_PAGE } from '../../src/core/updates';
import { fakeFetch, jsonResponse } from '../helpers/fetch';

describe('compareVersions', () => {
  it.each([
    ['1.0.0', '1.0.0', 0],
    ['v1.0.1', '1.0.0', 1],
    ['0.9.9', '0.10.0', -1],
    ['1.2', '1.2.0', 0],
    ['1.0.0-beta.1', '1.0.0', -1],
    ['1.0.0', '1.0.0-rc.1', 1],
    ['1.0.0-beta.10', '1.0.0-beta.2', 1],
    ['2.0.0', '10.0.0', -1],
  ])('%s vs %s = %i', (a, b, r) => expect(compareVersions(a, b)).toBe(r));
});

describe('checkForUpdate', () => {
  it('reports a newer release', async () => {
    const f = fakeFetch(
      jsonResponse({
        tag_name: 'v0.2.0',
        html_url: 'https://github.com/rrachitp/branchloom/releases/tag/v0.2.0',
        body: 'Notes',
      }),
    );
    const info = await checkForUpdate('0.1.0', f);
    expect(info).toEqual({
      available: true,
      latest: '0.2.0',
      url: 'https://github.com/rrachitp/branchloom/releases/tag/v0.2.0',
      notes: 'Notes',
    });
    expect(f.calls[0]!.url).toBe(RELEASES_API);
  });

  it('ignores drafts, pre-releases, older versions and foreign URLs', async () => {
    expect(
      (await checkForUpdate('0.1.0', fakeFetch(jsonResponse({ tag_name: 'v0.3.0', prerelease: true }))))
        .available,
    ).toBe(false);
    expect((await checkForUpdate('0.1.0', fakeFetch(jsonResponse({ tag_name: 'v0.0.9' })))).available).toBe(
      false,
    );
    const evil = await checkForUpdate(
      '0.1.0',
      fakeFetch(jsonResponse({ tag_name: 'v9', html_url: 'https://evil.example' })),
    );
    expect(evil.url).toBe(RELEASES_PAGE);
  });

  it('handles "no releases yet" and errors', async () => {
    expect((await checkForUpdate('0.1.0', fakeFetch(jsonResponse({}, 404)))).available).toBe(false);
    await expect(checkForUpdate('0.1.0', fakeFetch(jsonResponse({}, 500)))).rejects.toThrow(/500/);
  });
});
