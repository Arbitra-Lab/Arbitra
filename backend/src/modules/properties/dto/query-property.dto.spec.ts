import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { QueryPropertyDto } from './query-property.dto';

describe('QueryPropertyDto pagination', () => {
  const check = async (query: Record<string, string>) => {
    const dto = plainToInstance(QueryPropertyDto, query);
    const errors = await validate(dto);
    return { dto, invalid: errors.map((error) => error.property) };
  };

  it('defaults to the first page of 10 items', async () => {
    const { dto, invalid } = await check({});

    expect(invalid).toEqual([]);
    expect(dto.page).toBe(1);
    expect(dto.limit).toBe(10);
  });

  it('converts query-string values to numbers', async () => {
    const { dto, invalid } = await check({ page: '3', limit: '25' });

    expect(invalid).toEqual([]);
    expect(dto.page).toBe(3);
    expect(dto.limit).toBe(25);
  });

  it.each(['1', '100'])('accepts a limit of %s', async (limit) => {
    const { invalid } = await check({ limit });

    expect(invalid).toEqual([]);
  });

  it.each(['0', '-1', '101', '100000', 'all'])(
    'rejects a limit of %s',
    async (limit) => {
      const { invalid } = await check({ limit });

      expect(invalid).toEqual(['limit']);
    },
  );

  it.each(['0', '-1', 'last'])('rejects page %s', async (page) => {
    const { invalid } = await check({ page });

    expect(invalid).toEqual(['page']);
  });
});
