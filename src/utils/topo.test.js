const worldTopo = require('../static/map/world-countries-110m.json');
const {
  PALETTE,
  decodeCountryFeatures,
  drawWorldMap,
  featureBox,
  padCountryId,
  pickNonOverlappingLabels,
  project,
  resolveCountryId,
  stitchRing
} = require('./topo.js');

describe('topo: 国家 id', () => {
  it('补零到 3 位，避免 076 -> 76', () => {
    expect(padCountryId(76)).toBe('076');
    expect(padCountryId('68')).toBe('068');
    expect(padCountryId('104')).toBe('104');
    expect(padCountryId(null)).toBe('000');
  });
});

describe('topo: arc 拼接', () => {
  const arcs = [
    [[0, 0], [0, 1], [0, 2]],
    [[0, 2], [1, 2], [2, 2]],
    [[2, 2], [0, 2]]
  ];

  it('拼接相邻 arc 时跳过重复首点', () => {
    const ring = stitchRing([0, 1], arcs);
    expect(ring).toEqual([[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]]);
  });

  it('负索引表示反向引用（~index === -index - 1）', () => {
    const ring = stitchRing([0, ~2], arcs);
    expect(ring).toEqual([[0, 0], [0, 1], [0, 2], [2, 2]]);
  });

  it('空索引返回空环', () => {
    expect(stitchRing([], arcs)).toEqual([]);
    expect(stitchRing([99], arcs)).toEqual([]);
  });
});

describe('topo: 真实世界地图数据', () => {
  const features = decodeCountryFeatures(worldTopo);

  it('能解码出全部国家，且剔除南极洲', () => {
    expect(features.length).toBeGreaterThan(170);
    expect(features.length).toBeLessThanOrEqual(177);
    expect(features.find((f) => f.id === '010')).toBeUndefined();
  });

  it('每个 feature 都有补零 id 与多边形', () => {
    for (const feature of features) {
      expect(feature.id).toMatch(/^\d{3}$/);
      expect(feature.rings.length).toBeGreaterThan(0);
    }
  });

  it('关键产地的 id 与坐标范围正确', () => {
    const byId = new Map(features.map((f) => [f.id, f]));
    expect(byId.get('231').name).toBe('Ethiopia');
    expect(byId.get('076').name).toBe('Brazil');
    expect(byId.get('360').name).toBe('Indonesia');
    expect(byId.get('170').name).toBe('Colombia');

    for (const id of ['231', '076', '360', '170']) {
      const feature = byId.get(id);
      for (const ring of feature.rings) {
        for (const [lon, lat] of ring) {
          expect(lon).toBeGreaterThanOrEqual(-180.5);
          expect(lon).toBeLessThanOrEqual(180.5);
          expect(lat).toBeGreaterThanOrEqual(-90);
          expect(lat).toBeLessThanOrEqual(90);
        }
      }
    }
  });
});

describe('topo: 等距圆柱投影', () => {
  const width = 360;
  const height = 143;

  it('经度 -180/180 映射到左右边界', () => {
    expect(project(-180, 0, width, height)[0]).toBe(0);
    expect(project(180, 0, width, height)[0]).toBe(width);
    expect(project(0, 0, width, height)[0]).toBe(180);
  });

  it('纬度 83 映射到顶部，-60 映射到底部', () => {
    expect(project(0, 83, width, height)[1]).toBe(0);
    expect(project(0, -60, width, height)[1]).toBe(height);
  });

  it('超出范围的纬度被裁剪而不是画到画布外', () => {
    expect(project(0, 90, width, height)[1]).toBe(0);
    expect(project(0, -90, width, height)[1]).toBe(height);
  });
});

describe('topo: 国家包围盒', () => {
  it('用最大的环计算中心点', () => {
    const feature = {
      id: '999',
      rings: [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10]
        ]
      ]
    };
    const box = featureBox(feature, 360, 143);
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
    expect(box.centerX).toBeGreaterThan(box.left);
    expect(box.centerX).toBeLessThan(box.right);
    expect(box.centerY).toBeGreaterThan(box.top);
    expect(box.centerY).toBeLessThan(box.bottom);
  });

  it('没有环时返回 null', () => {
    expect(featureBox({ rings: [] }, 100, 100)).toBeNull();
  });
});

describe('topo: 产地名称映射', () => {
  it('常见写法都能映射到 ISO 数字码', () => {
    expect(resolveCountryId('埃塞俄比亚')).toBe('231');
    expect(resolveCountryId('埃塞')).toBe('231');
    expect(resolveCountryId('肯尼亚')).toBe('404');
    expect(resolveCountryId('哥伦比亚')).toBe('170');
    expect(resolveCountryId('巴拿马')).toBe('591');
    expect(resolveCountryId('哥斯达黎加')).toBe('188');
    expect(resolveCountryId('巴西')).toBe('076');
    expect(resolveCountryId('玻利维亚')).toBe('068');
    expect(resolveCountryId('缅甸')).toBe('104');
    expect(resolveCountryId('云南')).toBe('156');
  });

  it('「印度尼西亚」不会被「印度」抢先命中', () => {
    expect(resolveCountryId('印度尼西亚')).toBe('360');
    expect(resolveCountryId('印尼')).toBe('360');
    expect(resolveCountryId('印度')).toBe('356');
    expect(resolveCountryId('印度尼西亚 苏门答腊')).toBe('360');
  });

  it('容忍空格、括号与大小写差异', () => {
    expect(resolveCountryId(' 埃塞俄比亚 ')).toBe('231');
    expect(resolveCountryId('哥斯达黎加（塔拉珠）')).toBe('188');
  });

  it('纯数字按 ISO 码处理', () => {
    expect(resolveCountryId('76')).toBe('076');
    expect(resolveCountryId('076')).toBe('076');
  });

  it('未知/空值返回 null', () => {
    expect(resolveCountryId('未知')).toBeNull();
    expect(resolveCountryId('')).toBeNull();
    expect(resolveCountryId(null)).toBeNull();
    expect(resolveCountryId('国家04')).toBeNull();
  });
});

describe('topo: 绘制调用', () => {
  const createFakeCtx = () => {
    const calls = [];
    const record = (name) => (...args) => calls.push([name, ...args]);
    return {
      calls,
      beginPath: record('beginPath'),
      moveTo: record('moveTo'),
      lineTo: record('lineTo'),
      closePath: record('closePath'),
      fill: record('fill'),
      stroke: record('stroke'),
      setFillStyle: record('setFillStyle'),
      setStrokeStyle: record('setStrokeStyle'),
      setLineWidth: record('setLineWidth')
    };
  };

  it('每个国家只 beginPath 一次，并填充 + 描边', () => {
    const ctx = createFakeCtx();
    const features = [
      {
        id: '231',
        rings: [
          [
            [30, 0],
            [40, 0],
            [40, 10],
            [30, 10]
          ]
        ]
      },
      {
        id: '404',
        rings: [
          [
            [34, -4],
            [42, -4],
            [42, 4],
            [34, 4]
          ]
        ]
      }
    ];

    drawWorldMap(ctx, features, { width: 360, height: 143, colorOf: () => '#123456' });

    const names = ctx.calls.map((c) => c[0]);
    expect(names.filter((n) => n === 'beginPath')).toHaveLength(2);
    expect(names.filter((n) => n === 'fill')).toHaveLength(2);
    expect(names.filter((n) => n === 'stroke')).toHaveLength(2);
    expect(names.filter((n) => n === 'moveTo')).toHaveLength(2);
    expect(names.filter((n) => n === 'lineTo')).toHaveLength(6);
    expect(ctx.calls.find((c) => c[0] === 'setFillStyle')[1]).toBe('#123456');
    expect(ctx.calls.find((c) => c[0] === 'setStrokeStyle')[1]).toBe(PALETTE.white);
  });
});

describe('topo: 地图标签防重叠', () => {
  it('按优先级保留标签，重叠的跳过', () => {
    const picked = pickNonOverlappingLabels(
      [
        { key: 'ETH', x: 50, y: 50, text: '埃塞俄比亚', priority: 978 },
        { key: 'KEN', x: 54, y: 50, text: '肯尼亚', priority: 580 },
        { key: 'PER', x: 200, y: 50, text: '秘鲁', priority: 190 }
      ],
      { fontSize: 10, labelHeight: 12, padding: 2 }
    );
    expect(picked).toEqual(['ETH', 'PER']);
  });

  it('不重叠的标签全部保留，空文本丢弃', () => {
    const picked = pickNonOverlappingLabels(
      [
        { key: 'A', x: 20, y: 20, text: '甲', priority: 1 },
        { key: 'B', x: 120, y: 20, text: '乙', priority: 1 },
        { key: 'C', x: 220, y: 20, text: '', priority: 99 }
      ],
      { fontSize: 10, labelHeight: 12, padding: 2 }
    );
    expect(picked).toEqual(['A', 'B']);
  });

  it('相邻但不重叠的标签都保留', () => {
    const picked = pickNonOverlappingLabels(
      [
        { key: 'A', x: 50, y: 50, text: '甲', priority: 2 },
        { key: 'B', x: 80, y: 50, text: '乙', priority: 1 }
      ],
      { fontSize: 10, labelHeight: 12, padding: 2 }
    );
    expect(picked).toEqual(['A', 'B']);
  });
});
