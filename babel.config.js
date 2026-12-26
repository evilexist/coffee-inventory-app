// Jest 只用来跑单元测试：把 src / api / shared 下的 ESM 与 TypeScript 转换成 CommonJS。
// Vite 构建不使用这个配置（plugin-legacy 显式关闭了 babel 配置文件读取）。
module.exports = {
  presets: [
    ['@babel/preset-env', { targets: { node: 'current' } }],
    '@babel/preset-typescript'
  ]
};
