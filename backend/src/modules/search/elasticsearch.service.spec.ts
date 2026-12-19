import { ConfigService } from '@nestjs/config';
import { ElasticsearchService } from './elasticsearch.service';

describe('ElasticsearchService query structure', () => {
  let service: ElasticsearchService;
  let fetchMock: jest.SpyInstance;

  const response = {
    ok: true,
    status: 200,
    json: async () => ({ hits: { total: { value: 0 }, hits: [] } }),
  } as unknown as Response;

  const lastSearchBody = () => {
    const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    expect(url).toBe('http://localhost:9200/properties/_search');
    return JSON.parse((init as RequestInit).body as string);
  };

  beforeEach(async () => {
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(response);
    const config = {
      get: (_key: string, fallback: string) => fallback,
    } as unknown as ConfigService;
    service = new ElasticsearchService(config);
    await service.onModuleInit();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends exact-match and range criteria as non-scoring filters', async () => {
    await service.search({
      city: 'Lagos',
      state: 'LA',
      country: 'NG',
      type: 'apartment',
      bedrooms: 2,
      bathrooms: 1,
      minPrice: 500,
      maxPrice: 2000,
      amenities: ['parking', 'wifi'],
      location: { lat: 6.5, lon: 3.4, radius: '5km' },
    });

    const { bool } = lastSearchBody().query;
    expect(bool.must).toEqual([{ match_all: {} }]);
    expect(bool.filter).toEqual([
      { term: { city: 'Lagos' } },
      { term: { state: 'LA' } },
      { term: { country: 'NG' } },
      { term: { type: 'apartment' } },
      { term: { bedrooms: 2 } },
      { term: { bathrooms: 1 } },
      { range: { price: { gte: 500, lte: 2000 } } },
      { terms: { amenities: ['parking', 'wifi'] } },
      {
        geo_distance: { distance: '5km', location: { lat: 6.5, lon: 3.4 } },
      },
    ]);
  });

  it('scores only the free-text query', async () => {
    await service.search({ query: 'garden', city: 'Lagos' });

    const { bool } = lastSearchBody().query;
    expect(bool.must).toHaveLength(1);
    expect(bool.must[0].multi_match.query).toBe('garden');
    expect(bool.filter).toEqual([{ term: { city: 'Lagos' } }]);
  });
});
