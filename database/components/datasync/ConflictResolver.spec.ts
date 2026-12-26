import { readFileSync } from 'node:fs';
import { transformWithEsbuild } from 'vite';
import { computed, ref } from 'vue';
import { it, expect, vi } from 'vitest';
import { conflictContent } from '../../utils/document-conflicts';
/** Exercise actual setup state with fixture-only transport. */
it('resets clean contexts, recovers errors, preserves edits and serializes requests', async () => {
  const source = readFileSync(new URL('./ConflictResolver.vue', import.meta.url), 'utf8').split('<script setup lang="ts">')[1]!.split('</script>')[0]!.replace(/^import .*;$/gm, '');
  const { code } = await transformWithEsbuild(source, 'resolver.ts', { loader: 'ts' });
  const fetch = vi.fn();
  const s = new Function('computed', 'ref', 'onMounted', 'defineProps', 'defineEmits', 'useId', 'conflictContent', '$fetch', code + '\nreturn { scan, load, switchSide, save, side, draft, dirty, selected, busy, needsRefresh };')(computed, ref, () => {}, () => ({ dbName: 'fixture' }), () => () => {}, () => 'fixture', conflictContent, fetch);
  const leaves = [{ _id: 'doc', _rev: '2-a', title: 'nonempty' }];
  for (const side of ['remote', 'local', 'remote', 'local']) {
    fetch.mockResolvedValueOnce({ leaves }); await s.load(); expect(s.dirty.value).toBe(false);
    fetch.mockResolvedValueOnce({ items: [], total: 0 }); s.switchSide(side);
    await Promise.resolve(); await Promise.resolve();
    expect(s.side.value).toBe(side); expect(s.dirty.value).toBe(false); expect(s.selected.value).toBe('');
  }
  fetch.mockResolvedValueOnce({ leaves }); await s.load();
  fetch.mockRejectedValueOnce(new Error('offline')); await s.load(); expect(s.dirty.value).toBe(false);
  fetch.mockResolvedValueOnce({ leaves }); await s.load();
  s.draft.value = '{"title":"edited"}'; const count = fetch.mock.calls.length;
  await s.scan(); await s.load(); s.switchSide('remote'); expect(fetch).toHaveBeenCalledTimes(count);
  s.needsRefresh.value = true;
  let finish: any; fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const pending = s.load(); await s.load(); s.switchSide('remote'); await s.save();
  expect(fetch).toHaveBeenCalledTimes(count + 1); finish({ leaves }); await pending; expect(s.dirty.value).toBe(false);
});
