import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createUpdater } from '../lib/update.js';

test('nhận ra bản mới, cập nhật được, file sửa tay thì không đè', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'up-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: path.join(root, dir), stdio: 'pipe' });
  const commit = (text) => { writeFileSync(path.join(root, 'src', 'a.txt'), text); git('src', 'add', '-A'); git('src', 'commit', '-qm', text); };
  execFileSync('git', ['init', '-q', '-b', 'main', path.join(root, 'src')]);
  commit('mot');
  execFileSync('git', ['clone', '-q', path.join(root, 'src'), path.join(root, 'app')]);
  const up = createUpdater({ root: path.join(root, 'app') });
  assert.equal((await up.check()).available, false);
  commit('hai');
  assert.deepEqual((await up.check()).notes, ['hai']);
  assert.equal(await up.apply(), true);
  assert.equal(readFileSync(path.join(root, 'app', 'a.txt'), 'utf8'), 'hai');
  // Bấm hai lần cùng lúc thì chỉ chạy một lượt, không vướng nhau.
  commit('hai ruoi');
  assert.deepEqual(await Promise.all([up.apply(), up.apply()]), [true, true]);
  assert.equal(readFileSync(path.join(root, 'app', 'a.txt'), 'utf8'), 'hai ruoi');
  commit('ba');
  writeFileSync(path.join(root, 'app', 'a.txt'), 'sua tay');
  await assert.rejects(up.apply(), /đã bị sửa/);
  assert.equal(readFileSync(path.join(root, 'app', 'a.txt'), 'utf8'), 'sua tay');
  assert.equal(createUpdater({ root }).status().supported, false);
});
