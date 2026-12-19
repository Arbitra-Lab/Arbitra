import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query/client';
import { queryKeys } from '@/lib/query/keys';

// A prefetch only helps if the later read is served from the cache (#620).
describe('query prefetching with the shared client defaults', () => {
  const queryKey = queryKeys.properties.detail('p1');
  let client: ReturnType<typeof createQueryClient>;

  beforeEach(() => {
    vi.useFakeTimers();
    client = createQueryClient();
  });

  afterEach(() => {
    client.clear();
    vi.useRealTimers();
  });

  it('serves a prefetched result without a second request while fresh', async () => {
    const queryFn = vi.fn().mockResolvedValue({ id: 'p1' });

    await client.prefetchQuery({ queryKey, queryFn });
    vi.advanceTimersByTime(29_000);
    const result = await client.fetchQuery({ queryKey, queryFn });

    expect(result).toEqual({ id: 'p1' });
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it('requests again once the prefetched result is stale', async () => {
    const queryFn = vi.fn().mockResolvedValue({ id: 'p1' });

    await client.prefetchQuery({ queryKey, queryFn });
    vi.advanceTimersByTime(31_000);
    await client.fetchQuery({ queryKey, queryFn });

    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('does not throw or cache data when a prefetch fails', async () => {
    const queryFn = vi.fn().mockRejectedValue(new Error('network down'));

    await expect(
      client.prefetchQuery({ queryKey, queryFn, retry: false }),
    ).resolves.toBeUndefined();
    expect(client.getQueryData(queryKey)).toBeUndefined();
  });
});
