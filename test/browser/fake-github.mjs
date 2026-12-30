/** A GitHub that lives in memory, put between the browser and api.github.com.
 *  It starts from the files in this folder and never lets a request out. */
import { readFileSync } from 'node:fs';
import { COLLECTIONS } from '../../admin/schema.js';
import { fakeGitHub } from '../fixtures/fake-github.js';

const ROOT = new URL('../../', import.meta.url);
const PATHS = [...COLLECTIONS.map((c) => c.file), 'data/blocks-registry.json', 'index.html', 'manifest.json'];
const HEADERS = {
  'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*',
  'content-type': 'application/json', 'cache-control': 'no-store',
};

/** `context`: a Playwright browser context. Returns the fake, with `commits`
 *  (each `{ message, paths }`) and `signedOut`, which answers 401 while true. */
export async function installFakeGitHub(context, files = {}) {
  const github = fakeGitHub({ ...Object.fromEntries(PATHS.map((path) => [path, readFileSync(new URL(path, ROOT), 'utf8')])), ...files });
  github.commits = [];
  github.signedOut = false;
  let tree = [];
  await context.route('https://api.github.com/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const answer = (status, body) => route.fulfill({ status, headers: HEADERS, body: JSON.stringify(body) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
    if (github.signedOut) return answer(401, { message: 'Bad credentials' });
    if (url.pathname === '/user') return answer(200, { login: 'test' });
    // The page asks when the CV last changed.
    if (method === 'GET' && url.pathname.endsWith('/commits') && url.searchParams.has('path')) {
      return answer(200, [{ commit: { committer: { date: '2026-10-29T10:00:00Z' } } }]);
    }
    const body = request.postData();
    const sent = body ? JSON.parse(body) : null;
    if (method === 'POST' && url.pathname.endsWith('/git/trees')) tree = sent.tree.map(({ path }) => path);
    if (method === 'POST' && url.pathname.endsWith('/git/commits')) github.commits.push({ message: sent.message, paths: tree });
    const response = await github.fetch(url.href, { method, body });
    return answer(response.status, await response.json());
  });
  return github;
}
