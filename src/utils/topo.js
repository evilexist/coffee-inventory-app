/**
 * 极简 TopoJSON 解码 + 等距圆柱投影 + 国家名映射。
 *
 * 只服务 `src/static/map/world-countries-110m.json`：对象只有 countries / land，
 * 几何类型只有 Polygon / MultiPolygon。不引入任何地图库，纯函数，便于 Jest 直接测试。
 */

// 南极洲（不在咖啡产地语境里，且会让投影比例失真）
const ANTARCTICA_ID = '010';

const LAT_MIN = -60;
const LAT_MAX = 83;

// 只取现有调色板（App.vue CSS 变量的十六进制值；canvas 不认 var()）
const PALETTE = {
  borderLight: '#F0EBE3',
  textSubtle: '#9C8B7E',
  accent: '#D4A574',
  primaryLight: '#A67C52',
  primary: '#8B5A2B',
  primaryDark: '#6B4423',
  text: '#3D3229',
  white: '#FFFFFF'
};

export function padCountryId(id) {
  return String(id == null ? '' : id).padStart(3, '0');
}

/**
 * 解码 arcs。有 transform 时是 delta 编码，需要累加后做 scale/translate；
 * 没有 transform 时点本身就是绝对坐标。
 * @returns {Array<Array<[number, number]>>} [lon, lat] 数组的数组
 */
export function decodeArcs(topology) {
  const arcs = (topology && topology.arcs) || [];
  const transform = topology && topology.transform;

  return arcs.map((arc) => {
    if (!transform) {
      return (arc || []).map((p) => [Number(p[0]), Number(p[1])]);
    }
    let x = 0;
    let y = 0;
    return (arc || []).map((p) => {
      x += p[0];
      y += p[1];
      return [
        x * transform.scale[0] + transform.translate[0],
        y * transform.scale[1] + transform.translate[1]
      ];
    });
  });
}

/**
 * 把一条环（ring）的 arc 索引拼成完整坐标环。
 * 负索引表示反向引用，规则：~index === -index - 1。
 * 相邻 arc 的首点重复，拼接时跳过后续 arc 的第一个点。
 */
export function stitchRing(arcIndices, arcs) {
  const ring = [];
  for (const rawIndex of arcIndices || []) {
    const index = rawIndex < 0 ? ~rawIndex : rawIndex;
    const arc = arcs[index];
    if (!arc || arc.length === 0) continue;
    const points = rawIndex < 0 ? arc.slice().reverse() : arc;
    const start = ring.length === 0 ? 0 : 1;
    for (let i = start; i < points.length; i += 1) {
      ring.push(points[i]);
    }
  }
  return ring;
}

export function geometryToRings(geometry, arcs) {
  if (!geometry || !geometry.arcs) return [];
  if (geometry.type === 'Polygon') {
    return geometry.arcs.map((ring) => stitchRing(ring, arcs)).filter((r) => r.length > 0);
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.arcs
      .reduce((all, polygon) => all.concat(polygon.map((ring) => stitchRing(ring, arcs))), [])
      .filter((r) => r.length > 0);
  }
  return [];
}

/**
 * TopoJSON -> [{ id, name, rings }]
 * id 统一补零为 3 位字符串，避免 `076` 被当成 76 后匹配失败。
 */
export function decodeCountryFeatures(topology) {
  if (!topology || !topology.objects || !topology.objects.countries) return [];
  const geometries = topology.objects.countries.geometries || [];
  const arcs = decodeArcs(topology);

  return geometries
    .map((geometry) => ({
      id: padCountryId(geometry.id),
      name: (geometry.properties && geometry.properties.name) || '',
      rings: geometryToRings(geometry, arcs)
    }))
    .filter((feature) => feature.id !== ANTARCTICA_ID && feature.rings.length > 0);
}

/**
 * 等距圆柱投影：经度铺满宽度，纬度裁剪到 [-60, 83]。
 * @returns {[number, number]} 画布坐标 [x, y]
 */
export function project(lon, lat, width, height) {
  const clampedLat = Math.max(LAT_MIN, Math.min(LAT_MAX, lat));
  const x = ((lon + 180) / 360) * width;
  const y = ((LAT_MAX - clampedLat) / (LAT_MAX - LAT_MIN)) * height;
  return [x, y];
}

/**
 * 国家的画布包围盒与中心点。多岛国家用外接矩形面积最大的那个环代表。
 */
export function featureBox(feature, width, height) {
  let best = null;
  for (const ring of feature.rings || []) {
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const point of ring) {
      const lon = point[0];
      const lat = point[1];
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) continue;
    const area = (maxLon - minLon) * (maxLat - minLat);
    if (!best || area > best.area) {
      best = { area, minLon, maxLon, minLat, maxLat };
    }
  }
  if (!best) return null;

  const [left, top] = project(best.minLon, best.maxLat, width, height);
  const [right, bottom] = project(best.maxLon, best.minLat, width, height);
  const center = project((best.minLon + best.maxLon) / 2, (best.minLat + best.maxLat) / 2, width, height);

  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    centerX: center[0],
    centerY: center[1]
  };
}

/**
 * 贪心挑选互不重叠的地图标签：按 priority 从大到小放置，撞到已放置的矩形就跳过。
 * 小屏上国家挨得近时，宁可少画几个标签，也不要把文字叠在一起。
 *
 * @param {Array<{key: string, x: number, y: number, text: string, priority?: number}>} candidates
 * @param {{fontSize?: number, charWidth?: number, labelHeight?: number, padding?: number}} [options]
 * @returns {string[]} 可绘制标签的 key
 */
export function pickNonOverlappingLabels(candidates, options = {}) {
  const fontSize = Number(options.fontSize) || 10;
  const charWidth = Number(options.charWidth) || fontSize;
  const labelHeight = Number(options.labelHeight) || fontSize + 2;
  const padding = Number(options.padding) || 2;

  const sorted = (candidates || []).slice().sort((a, b) => {
    const diff = (Number(b && b.priority) || 0) - (Number(a && a.priority) || 0);
    if (diff !== 0) return diff;
    return String(a && a.key).localeCompare(String(b && b.key));
  });

  const placed = [];
  const picked = [];

  for (const candidate of sorted) {
    if (!candidate) continue;
    const text = String(candidate.text || '');
    if (!text) continue;
    const x = Number(candidate.x) || 0;
    const y = Number(candidate.y) || 0;
    const width = Math.max(1, text.length * charWidth) + padding * 2;
    const height = labelHeight + padding * 2;
    const box = {
      left: x - width / 2,
      right: x + width / 2,
      top: y - height / 2,
      bottom: y + height / 2
    };
    const overlap = placed.some(
      (other) =>
        !(box.right < other.left || box.left > other.right || box.bottom < other.top || box.top > other.bottom)
    );
    if (overlap) continue;
    placed.push(box);
    picked.push(String(candidate.key));
  }

  return picked;
}

/**
 * 绘制整张世界地图。ctx 兼容 uni.createCanvasContext（H5 与小程序）。
 */
export function drawWorldMap(ctx, features, options) {
  const {
    width,
    height,
    colorOf = () => PALETTE.borderLight,
    strokeColor = PALETTE.white,
    lineWidth = 0.6
  } = options || {};

  for (const feature of features) {
    if (!feature.rings.length) continue;
    ctx.beginPath();
    for (const ring of feature.rings) {
      for (let i = 0; i < ring.length; i += 1) {
        const [x, y] = project(ring[i][0], ring[i][1], width, height);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.setFillStyle(colorOf(feature));
    ctx.fill();
    ctx.setStrokeStyle(strokeColor);
    ctx.setLineWidth(lineWidth);
    ctx.stroke();
  }
}

/** 常见咖啡产地的中文写法 -> ISO 3166-1 数字码（与 TopoJSON 的 id 对齐） */
const COUNTRY_ALIASES = {
  埃塞俄比亚: '231',
  埃塞: '231',
  肯尼亚: '404',
  哥伦比亚: '170',
  巴拿马: '591',
  秘鲁: '604',
  哥斯达黎加: '188',
  哥斯达: '188',
  巴西: '076',
  危地马拉: '320',
  危地: '320',
  洪都拉斯: '340',
  尼加拉瓜: '558',
  萨尔瓦多: '222',
  墨西哥: '484',
  牙买加: '388',
  多米尼加: '214',
  厄瓜多尔: '218',
  玻利维亚: '068',
  印度尼西亚: '360',
  印尼: '360',
  越南: '704',
  印度: '356',
  中国: '156',
  云南: '156',
  卢旺达: '646',
  布隆迪: '108',
  乌干达: '800',
  坦桑尼亚: '834',
  也门: '887',
  巴布亚新几内亚: '598',
  巴新: '598',
  泰国: '764',
  老挝: '418',
  缅甸: '104',
  菲律宾: '608',
  喀麦隆: '120',
  马拉维: '454'
};

function normalizeCountryName(name) {
  return String(name == null ? '' : name)
    .replace(/[\s\u3000·・()（）]/g, '')
    .toLowerCase();
}

// 长别名优先，避免「印度尼西亚」先命中「印度」
const ALIAS_ENTRIES = Object.keys(COUNTRY_ALIASES)
  .map((alias) => [normalizeCountryName(alias), COUNTRY_ALIASES[alias]])
  .sort((a, b) => b[0].length - a[0].length);

/**
 * 用户手填的产地文本 -> TopoJSON 国家 id。
 * 先精确匹配（含纯数字 ISO 码），再按最长别名做包含匹配；匹配不到返回 null。
 */
export function resolveCountryId(name) {
  const normalized = normalizeCountryName(name);
  if (!normalized) return null;

  if (/^\d{1,3}$/.test(normalized)) return padCountryId(normalized);

  for (const [alias, id] of ALIAS_ENTRIES) {
    if (normalized === alias) return id;
  }
  for (const [alias, id] of ALIAS_ENTRIES) {
    if (normalized.includes(alias)) return id;
  }
  return null;
}

export { PALETTE, LAT_MIN, LAT_MAX };
