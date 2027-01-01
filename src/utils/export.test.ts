import { buildJson, buildMarkdown } from './export';
import { normalizeCoffeeBean } from './storage';
import type { CoffeeBean } from '../types';

const BEAN: CoffeeBean = {
  id: 'bean-1',
  name: '埃塞 Hurre | 74158',
  originCountry: '埃塞俄比亚',
  originRegion: 'Hurre',
  brandRoaster: 'NAIZUI',
  roastLevel: '浅度烘焙',
  process: '双重发酵水洗',
  roastDate: '2026-12-29',
  stock: 100,
  imageUrl:
    'https://store123.public.blob.vercel-storage.com/beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg'
};

describe('export with imageUrl', () => {
  it('buildJson includes imageUrl in bean data', () => {
    const json = JSON.parse(buildJson([BEAN], [], []));
    expect(json.data.beans[0].imageUrl).toBe(BEAN.imageUrl);
  });

  it('buildMarkdown adds cover URL column and escapes pipe characters', () => {
    const markdown = buildMarkdown(
      [BEAN, { ...BEAN, id: 'bean-2', name: '无图豆', imageUrl: undefined }],
      [],
      []
    );
    expect(markdown).toContain('| 名称 | 标签 | 库存(g) | 封面 URL |');
    expect(markdown).toContain('|---|---|---:|---|');
    expect(markdown).toContain(`| ${BEAN.imageUrl} |`);
    expect(markdown).toContain('埃塞 Hurre \\| 74158');
    // 无图行以空列结尾
    expect(markdown).toMatch(/\| 无图豆 \| .* \| 100 \|  \|/);
    // 空列表占位行也包含新增列
    expect(buildMarkdown([], [], [])).toContain('| - | - | - | - |');
  });

  it('normalizeCoffeeBean maps image_url / imageUrl into imageUrl', () => {
    const snake = normalizeCoffeeBean({
      id: 'b1',
      name: '豆',
      stock: 50,
      image_url: BEAN.imageUrl
    });
    expect(snake.imageUrl).toBe(BEAN.imageUrl);

    const camel = normalizeCoffeeBean({ id: 'b2', name: '豆', imageUrl: BEAN.imageUrl });
    expect(camel.imageUrl).toBe(BEAN.imageUrl);

    const none = normalizeCoffeeBean({ id: 'b3', name: '豆', image_url: null });
    expect(none.imageUrl).toBeUndefined();
  });
});
