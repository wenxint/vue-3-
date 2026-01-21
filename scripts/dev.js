// @ts-check
// ============================================================================
// Vue 3 开发构建脚本
// ============================================================================
//
// 【脚本作用】
// 这个脚本用于开发环境的快速构建，执行 `pnpm dev` 时会运行此脚本。
// 它使用 esbuild 进行打包（比 rollup 快很多），并监听文件变化自动重新构建。
//
// 【为什么开发用 esbuild，生产用 rollup？】
// - esbuild: 用 Go 语言编写，构建速度极快（比 rollup 快 10-100 倍）
// - rollup: 生成的文件更小，tree-shaking 效果更好，适合生产环境
//
// 【常用命令示例】
// pnpm dev              → 构建 vue 包，格式为 global（IIFE），输出 vue.global.js
// pnpm dev reactivity   → 只构建 reactivity 包
// pnpm dev -f esm-browser → 构建为 ESM 浏览器格式
// pnpm dev -p           → 构建生产版本（压缩代码）
// ============================================================================

// Using esbuild for faster dev builds.
// We are still using Rollup for production builds because it generates
// smaller files and provides better tree-shaking.

import esbuild from 'esbuild' // 极速 JavaScript 打包工具
import fs from 'node:fs' // Node.js 文件系统模块
import { dirname, relative, resolve } from 'node:path' // 路径处理工具
import { fileURLToPath } from 'node:url' // URL 转文件路径
import { createRequire } from 'node:module' // 在 ESM 中使用 require
import { parseArgs } from 'node:util' // 命令行参数解析（Node.js 18.3+ 内置）
import { polyfillNode } from 'esbuild-plugin-polyfill-node' // Node.js API 的浏览器 polyfill

// ----------------------------------------------------------------------------
// 兼容性处理：在 ES Module 中模拟 CommonJS 的 require 和 __dirname
// ----------------------------------------------------------------------------
const require = createRequire(import.meta.url) // 创建 require 函数（ESM 中默认没有）
const __dirname = dirname(fileURLToPath(import.meta.url)) // 获取当前脚本所在目录

// ----------------------------------------------------------------------------
// 解析命令行参数
// ----------------------------------------------------------------------------
// 例如: pnpm dev vue reactivity -f esm-browser -p
//       ↑ positionals: ['vue', 'reactivity']
//       ↑ format: 'esm-browser'
//       ↑ prod: true
// ----------------------------------------------------------------------------
const {
  values: { format: rawFormat, prod, inline: inlineDeps },
  positionals, // 位置参数，即要构建的包名，如 ['vue', 'reactivity']
} = parseArgs({
  allowPositionals: true, // 允许位置参数（包名）
  options: {
    // -f 或 --format: 输出格式
    // 可选值: global(默认), esm-browser, esm-bundler, cjs
    format: {
      type: 'string',
      short: 'f',
      default: 'global',
    },
    // -p 或 --prod: 是否构建生产版本
    prod: {
      type: 'boolean',
      short: 'p',
      default: false,
    },
    // -i 或 --inline: 是否将所有依赖打包进去（而不是作为 external）
    inline: {
      type: 'boolean',
      short: 'i',
      default: false,
    },
  },
})

// 如果没指定格式，默认使用 'global'
const format = rawFormat || 'global'

// 如果没指定要构建的包，默认构建 'vue' 包
// 例如: pnpm dev → targets = ['vue']
//       pnpm dev reactivity runtime-core → targets = ['reactivity', 'runtime-core']
const targets = positionals.length ? positionals : ['vue']

// ----------------------------------------------------------------------------
// 确定 esbuild 的输出格式
// ----------------------------------------------------------------------------
// Vue 支持多种模块格式:
// - global (IIFE): 通过 <script> 标签直接引入，挂载到 window.Vue
// - esm-browser: 浏览器原生 ES Module，用 <script type="module">
// - esm-bundler: 给 webpack/vite 等打包工具用的 ES Module
// - cjs: CommonJS 格式，用于 Node.js
// ----------------------------------------------------------------------------
const outputFormat = format.startsWith('global')
  ? 'iife' // IIFE: 立即执行函数，(function(){ ... })()
  : format === 'cjs'
    ? 'cjs' // CommonJS: module.exports = ...
    : 'esm' // ES Module: export default ...

// 构建输出文件名的后缀
// 例如: 'global' → 'global'
//       'esm-bundler-runtime' → 'runtime.esm-bundler'
const postfix = format.endsWith('-runtime')
  ? `runtime.${format.replace(/-runtime$/, '')}`
  : format

// 读取私有包目录（packages-private），用于判断包的位置
const privatePackages = fs.readdirSync('packages-private')

// ----------------------------------------------------------------------------
// 遍历所有要构建的目标包，逐个配置并启动 esbuild
// ----------------------------------------------------------------------------
for (const target of targets) {
  // 判断包在 packages 还是 packages-private 目录
  const pkgBase = privatePackages.includes(target)
    ? `packages-private`
    : `packages`
  const pkgBasePath = `../${pkgBase}/${target}`

  // 读取目标包的 package.json，获取版本号、构建配置等信息
  const pkg = require(`${pkgBasePath}/package.json`)

  // ----------------------------------------------------------------------------
  // 确定输出文件路径
  // ----------------------------------------------------------------------------
  // 例如: packages/vue/dist/vue.global.js
  //       packages/reactivity/dist/reactivity.esm-browser.js
  //       packages/vue/dist/vue.global.prod.js (生产版本)
  // ----------------------------------------------------------------------------
  const outfile = resolve(
    __dirname,
    `${pkgBasePath}/dist/${
      target === 'vue-compat' ? `vue` : target // vue-compat 特殊处理，输出为 vue.xxx.js
    }.${postfix}.${prod ? `prod.` : ``}js`,
  )
  const relativeOutfile = relative(process.cwd(), outfile) // 用于日志输出的相对路径

  // ----------------------------------------------------------------------------
  // 配置外部依赖（不打包进最终文件的模块）
  // ----------------------------------------------------------------------------
  // external 的作用: 告诉 esbuild 这些模块不要打包，保持 import 语句
  // 例如: import { ref } from '@vue/reactivity' 会保留，而不是把代码打包进来
  // ----------------------------------------------------------------------------
  /** @type {string[]} */
  let external = []
  if (!inlineDeps) {
    // 对于 cjs 和 esm-bundler 格式，所有依赖都作为 external
    // 因为这些格式是给打包工具或 Node.js 用的，依赖会在运行时解析
    if (format === 'cjs' || format.includes('esm-bundler')) {
      external = [
        ...external,
        ...Object.keys(pkg.dependencies || {}), // package.json 中的 dependencies
        ...Object.keys(pkg.peerDependencies || {}), // package.json 中的 peerDependencies
        // Node.js 内置模块
        'path',
        'url',
        'stream',
      ]
    }

    // compiler-sfc 包的特殊处理：排除模板引擎等依赖
    if (target === 'compiler-sfc') {
      const consolidatePkgPath = require.resolve(
        '@vue/consolidate/package.json',
        {
          paths: [resolve(__dirname, `../packages/${target}/`)],
        },
      )
      const consolidateDeps = Object.keys(
        require(consolidatePkgPath).devDependencies,
      )
      external = [
        ...external,
        ...consolidateDeps,
        'fs',
        'vm',
        'crypto',
        'react-dom/server',
        'teacup/lib/express',
        'arc-templates/dist/es5',
        'then-pug',
        'then-jade',
      ]
    }
  }

  // ----------------------------------------------------------------------------
  // 配置 esbuild 插件
  // ----------------------------------------------------------------------------
  /** @type {Array<import('esbuild').Plugin>} */
  const plugins = [
    {
      // 自定义插件：每次构建完成后打印日志
      name: 'log-rebuild',
      setup(build) {
        build.onEnd(() => {
          console.log(`built: ${relativeOutfile}`)
        })
      },
    },
  ]

  // 如果需要在浏览器中使用 Node.js API，添加 polyfill 插件
  if (format !== 'cjs' && pkg.buildOptions?.enableNonBrowserBranches) {
    plugins.push(polyfillNode())
  }

  // ----------------------------------------------------------------------------
  // 启动 esbuild 构建（核心配置）
  // ----------------------------------------------------------------------------
  esbuild
    .context({
      // 【入口文件】这就是 Vue 源码的起点！
      // 例如: packages/vue/src/index.ts
      //       packages/reactivity/src/index.ts
      entryPoints: [resolve(__dirname, `${pkgBasePath}/src/index.ts`)],

      // 【输出文件】构建结果写入的位置
      outfile,

      // 【打包模式】将所有依赖打包成一个文件
      bundle: true,

      // 【外部依赖】这些模块不打包，保持 import 语句
      external,

      // 【Source Map】生成源码映射，方便在浏览器中调试原始 TypeScript 代码
      // 这就是为什么你能在 DevTools 中看到 .ts 源文件！
      sourcemap: true,

      // 【输出格式】iife / esm / cjs
      format: outputFormat,

      // 【全局变量名】仅用于 IIFE 格式，如 window.Vue
      globalName: pkg.buildOptions?.name,

      // 【目标平台】browser 或 node
      platform: format === 'cjs' ? 'node' : 'browser',

      // 【插件】
      plugins,

      // ----------------------------------------------------------------------------
      // 【编译时常量替换】这是 Vue 源码中条件编译的关键！
      // ----------------------------------------------------------------------------
      // 这些 __XXX__ 变量在源码中大量使用，esbuild 会在编译时替换为具体的值
      // 例如: if (__DEV__) { console.warn('...') }
      // 在开发版本中会保留，在生产版本中整个 if 块会被删除（tree-shaking）
      // ----------------------------------------------------------------------------
      define: {
        __COMMIT__: `"dev"`, // Git commit hash，开发时用 "dev"
        __VERSION__: `"${pkg.version}"`, // Vue 版本号，从 package.json 读取

        // 【环境标记】
        __DEV__: prod ? `false` : `true`, // 是否开发环境（控制警告信息等）
        __TEST__: `false`, // 是否测试环境

        // 【平台标记】
        __BROWSER__: String(
          format !== 'cjs' && !pkg.buildOptions?.enableNonBrowserBranches,
        ), // 是否浏览器环境
        __GLOBAL__: String(format === 'global'), // 是否全局构建（IIFE）
        __ESM_BUNDLER__: String(format.includes('esm-bundler')), // 是否 ESM bundler 版本
        __ESM_BROWSER__: String(format.includes('esm-browser')), // 是否 ESM 浏览器版本
        __CJS__: String(format === 'cjs'), // 是否 CommonJS 版本
        __SSR__: String(format !== 'global'), // 是否支持 SSR

        // 【兼容性标记】
        __COMPAT__: String(target === 'vue-compat'), // 是否 Vue 2 兼容版本

        // 【特性开关】这些可以在构建时开启/关闭某些功能
        __FEATURE_SUSPENSE__: `true`, // Suspense 组件
        __FEATURE_OPTIONS_API__: `true`, // Options API（data/methods/computed 写法）
        __FEATURE_PROD_DEVTOOLS__: `false`, // 生产环境的 DevTools 支持
        __FEATURE_PROD_HYDRATION_MISMATCH_DETAILS__: `true`, // SSR 水合不匹配的详细信息
      },
    })
    // 启动监听模式：文件变化时自动重新构建
    .then(ctx => ctx.watch())
}

// ============================================================================
// 【总结】这个脚本的执行流程：
// ============================================================================
// 1. 解析命令行参数（要构建哪些包、什么格式、是否生产版本）
// 2. 遍历每个要构建的包
// 3. 读取包的 package.json 获取配置
// 4. 确定输出文件路径和格式
// 5. 配置外部依赖（哪些不打包）
// 6. 配置编译时常量（__DEV__ 等）
// 7. 启动 esbuild 并进入监听模式
//
// 【学习重点】
// - sourcemap: true → 这就是为什么能在浏览器调试 TypeScript 源码
// - entryPoints → 这指向了 Vue 源码的入口文件
// - define → 理解这些常量对阅读 Vue 源码很重要
// ============================================================================
