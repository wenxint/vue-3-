# Monorepo 架构详解

> 本文以 Vue 3 源码为例，详细介绍 Monorepo（单一仓库）架构的概念、实现和最佳实践。

---

## 📖 什么是 Monorepo？

### 定义

**Monorepo**（Monolithic Repository，单一仓库）是一种项目管理策略：**将多个相关的项目/包放在同一个 Git 仓库中管理**。

### 与 Multirepo 的对比

```
【Multirepo - 多仓库】每个包一个仓库
├── vue-repo/           ← 仓库1
│   └── package.json
├── vue-reactivity-repo/ ← 仓库2
│   └── package.json
├── vue-compiler-repo/   ← 仓库3
│   └── package.json
└── ... 更多仓库

【Monorepo - 单一仓库】所有包在一个仓库
└── vue-core-repo/       ← 只有一个仓库
    ├── packages/
    │   ├── vue/
    │   ├── reactivity/
    │   └── compiler-core/
    └── package.json
```

---

## 🏗️ Vue 3 的 Monorepo 结构

### 目录结构

```
core/                              ← Git 仓库根目录
│
├── package.json                   ← 根配置（管理整个项目）
├── pnpm-workspace.yaml            ← pnpm 工作区配置
├── pnpm-lock.yaml                 ← 锁定所有包的依赖版本
│
├── packages/                      ← 【公开包】会发布到 npm
│   ├── vue/                       ← npm install vue
│   │   ├── package.json
│   │   └── src/
│   ├── reactivity/                ← npm install @vue/reactivity
│   │   ├── package.json
│   │   └── src/
│   ├── runtime-core/              ← npm install @vue/runtime-core
│   ├── runtime-dom/               ← npm install @vue/runtime-dom
│   ├── compiler-core/             ← npm install @vue/compiler-core
│   ├── compiler-dom/              ← npm install @vue/compiler-dom
│   ├── compiler-sfc/              ← npm install @vue/compiler-sfc
│   ├── server-renderer/           ← npm install @vue/server-renderer
│   └── shared/                    ← npm install @vue/shared
│
├── packages-private/              ← 【私有包】不发布到 npm
│   ├── sfc-playground/            ← play.vuejs.org 的源码
│   ├── template-explorer/         ← 模板编译器调试工具
│   └── dts-test/                  ← 类型测试
│
└── scripts/                       ← 构建/发布脚本
    ├── dev.js
    ├── build.js
    └── release.js
```

### 两个 package.json 的职责对比

| 位置 | 根目录 `/package.json` | 子包 `/packages/vue/package.json` |
|------|------------------------|-----------------------------------|
| **角色** | 项目管理者（不发布） | 具体的 npm 包（会发布） |
| **private** | `true` | 无（默认 false） |
| **name** | 无 | `"vue"` |
| **scripts** | 全局脚本（dev/build/test） | 包特定脚本（很少） |
| **dependencies** | 无 | 真正的运行时依赖 |
| **devDependencies** | 所有开发工具 | 无（共享根目录的） |

### 根目录 package.json 示例

```json
{
  "private": true,              // 不会发布到 npm
  "version": "3.5.27",
  "packageManager": "pnpm@10.25.0",
  "scripts": {
    "dev": "node scripts/dev.js",      // 开发构建
    "build": "node scripts/build.js",   // 生产构建
    "test": "vitest",                   // 测试
    "lint": "eslint --cache .",         // 代码检查
    "release": "node scripts/release.js" // 发布
  },
  "devDependencies": {
    "typescript": "~5.6.2",    // 所有包共享
    "vitest": "^3.2.4",        // 所有包共享
    "eslint": "^9.39.2",       // 所有包共享
    // ... 更多开发依赖
  }
}
```

### 子包 package.json 示例

```json
{
  "name": "vue",                // npm 包名
  "version": "3.5.27",
  "description": "The progressive JavaScript framework",
  "main": "index.js",           // CommonJS 入口
  "module": "dist/vue.runtime.esm-bundler.js",  // ESM 入口
  "types": "dist/vue.d.ts",     // 类型定义入口
  "dependencies": {
    "@vue/shared": "workspace:*",        // 引用本地包
    "@vue/compiler-dom": "workspace:*",
    "@vue/runtime-dom": "workspace:*"
  }
}
```

---

## 🔧 pnpm Workspace 详解

### pnpm-workspace.yaml

```yaml
packages:
  - 'packages/*'          # packages 目录下的所有文件夹都是独立的包
  - 'packages-private/*'  # packages-private 目录下的也是

catalog:                  # 【pnpm 9+ 新特性】统一管理依赖版本
  '@babel/parser': ^7.28.5
  'vite': ^5.4.15

onlyBuiltDependencies:    # 只构建这些依赖（优化安装速度）
  - '@swc/core'
  - 'esbuild'
```

### workspace:* 协议

在子包的 `package.json` 中，`workspace:*` 表示引用本地的其他包：

```json
{
  "dependencies": {
    "@vue/reactivity": "workspace:*"  // 使用本地的 reactivity 包
  }
}
```

**发布时的转换：**
```json
// 发布前（本地开发）
"@vue/reactivity": "workspace:*"

// 发布后（npm 上）
"@vue/reactivity": "3.5.27"  // 自动替换为真实版本号
```

### 常用 pnpm workspace 命令

```bash
# 安装所有包的依赖
pnpm install

# 在根目录运行脚本
pnpm dev

# 在特定包中运行命令
pnpm --filter vue build        # 只构建 vue 包
pnpm --filter @vue/reactivity test  # 只测试 reactivity 包

# 在所有包中运行命令
pnpm -r build                  # 递归构建所有包

# 添加依赖到特定包
pnpm add lodash --filter vue   # 给 vue 包添加 lodash

# 添加开发依赖到根目录
pnpm add -D typescript -w      # -w 表示 workspace root
```

---

## ✅ Monorepo 的优势

### 1. 代码共享更方便

```
【Multirepo 的痛苦】
1. 修改 shared 包
2. 发布 shared 到 npm
3. 在 vue 包中 npm update @vue/shared
4. 测试
5. 发布 vue
6. 在 runtime-core 中 npm update @vue/shared
7. ... 重复 N 次

【Monorepo 的快乐】
1. 修改 shared 包
2. 所有依赖它的包立即生效
3. 一次测试，一次发布
```

### 2. 统一的工具链配置

```
根目录统一配置：
├── tsconfig.json      ← TypeScript 配置
├── eslint.config.js   ← ESLint 配置
├── .prettierrc        ← Prettier 配置
├── vitest.config.ts   ← 测试配置
└── package.json       ← 所有开发依赖

子包继承根目录配置，不需要重复配置！
```

### 3. 原子化提交

一次 commit 可以同时修改多个包：

```bash
git commit -m "fix(reactivity,runtime-core): 修复响应式边界情况"
# 这个提交同时修改了 reactivity 和 runtime-core 两个包
```

### 4. 更容易重构

重命名一个函数，IDE 可以自动更新所有引用它的包。

### 5. 按需安装

用户可以只安装需要的功能：

```bash
# 完整版 Vue
npm install vue

# 只要响应式系统（可以配合 React 使用！）
npm install @vue/reactivity

# 只要编译器（写构建工具时用）
npm install @vue/compiler-sfc
```

### 6. 统一的 CI/CD

一套 GitHub Actions 配置管理所有包的测试、构建、发布。

---

## ❌ Monorepo 的挑战

### 1. 仓库体积大

所有代码都在一个仓库，clone 时间长。

**解决方案：**
```bash
# 浅克隆（只下载最近的提交）
git clone --depth 1 https://github.com/vuejs/core.git

# 部分克隆（按需下载文件）
git clone --filter=blob:none https://github.com/vuejs/core.git
```

### 2. 权限管理复杂

不同的包可能需要不同的维护者权限。

**解决方案：** 使用 GitHub 的 CODEOWNERS 文件。

### 3. 构建时间长

修改一个包可能触发所有包的重新构建。

**解决方案：**
- 使用增量构建
- 使用构建缓存（如 Turborepo）
- 按需构建（只构建变化的包）

### 4. 学习成本

新成员需要理解整个项目结构。

**解决方案：** 写好文档（就像你正在学习的这份！）

---

## 🛠️ Monorepo 工具对比

| 工具 | 包管理 | 构建缓存 | 特点 |
|------|--------|----------|------|
| **pnpm workspace** | ✅ | ❌ | Vue 3 使用，速度快，硬链接节省磁盘 |
| **npm workspace** | ✅ | ❌ | npm 7+ 内置，最简单 |
| **yarn workspace** | ✅ | ❌ | 成熟稳定 |
| **Lerna** | ✅ | ❌ | 元老级工具，现已被 nx 收购 |
| **Turborepo** | ❌ | ✅ | 专注构建缓存，可配合上述工具使用 |
| **Nx** | ✅ | ✅ | 功能最全，但较重 |

**Vue 3 的选择：pnpm workspace**
- 安装速度快（硬链接）
- 磁盘空间省（共享依赖）
- 配置简单
- 对 workspace 协议支持好

---

## 📚 实际操作：理解 Vue 3 的包依赖

### 依赖关系图

```
                    ┌─────────────────┐
                    │      vue        │  ← 最终用户使用的包
                    └────────┬────────┘
                             │
            ┌────────────────┼────────────────┐
            │                │                │
            ▼                ▼                ▼
   ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐
   │compiler-dom │  │ runtime-dom │  │ server-renderer │
   └──────┬──────┘  └──────┬──────┘  └────────┬────────┘
          │                │                  │
          ▼                ▼                  │
   ┌─────────────┐  ┌─────────────┐           │
   │compiler-core│  │runtime-core │ ←─────────┘
   └──────┬──────┘  └──────┬──────┘
          │                │
          │                ▼
          │         ┌─────────────┐
          │         │ reactivity  │  ← 最核心，可独立使用
          │         └──────┬──────┘
          │                │
          └────────┬───────┘
                   ▼
            ┌─────────────┐
            │   shared    │  ← 工具函数
            └─────────────┘
```

### 查看某个包的依赖

```bash
# 查看 vue 包依赖了哪些本地包
cat packages/vue/package.json | grep "workspace"

# 结果：
# "@vue/shared": "workspace:*",
# "@vue/compiler-dom": "workspace:*",
# "@vue/runtime-dom": "workspace:*",
# "@vue/compiler-sfc": "workspace:*",
# "@vue/server-renderer": "workspace:*"
```

---

## 🎓 Monorepo 最佳实践

### 1. 保持包的职责单一

```
✅ 好的设计：
packages/
├── reactivity/      ← 只管响应式
├── runtime-core/    ← 只管运行时核心
└── runtime-dom/     ← 只管 DOM 操作

❌ 不好的设计：
packages/
└── everything/      ← 什么都管
```

### 2. 避免循环依赖

```
✅ 正确：A → B → C（单向依赖）

❌ 错误：A → B → C → A（循环依赖）
```

### 3. 共享配置提升到根目录

```
根目录/
├── tsconfig.json         ← 基础 TypeScript 配置
├── packages/
│   └── vue/
│       └── tsconfig.json ← 继承根目录配置
│           {
│             "extends": "../../tsconfig.json"
│           }
```

### 4. 使用 workspace 协议引用本地包

```json
// 正确 ✅
"dependencies": {
  "@vue/shared": "workspace:*"
}

// 错误 ❌（会从 npm 下载而不是用本地的）
"dependencies": {
  "@vue/shared": "^3.5.0"
}
```

### 5. 锁定依赖版本

```bash
# pnpm-lock.yaml 必须提交到 Git
git add pnpm-lock.yaml
```

---

## 🔗 使用 Monorepo 的知名项目

| 项目 | 仓库 | 使用的工具 |
|------|------|-----------|
| **Vue 3** | vuejs/core | pnpm workspace |
| **React** | facebook/react | yarn workspace |
| **Babel** | babel/babel | yarn workspace + Lerna |
| **pnpm** | pnpm/pnpm | pnpm workspace |
| **Vite** | vitejs/vite | pnpm workspace |
| **Next.js** | vercel/next.js | pnpm workspace + Turborepo |
| **TypeScript** | microsoft/TypeScript | 自研 |

---

## 📝 总结

| 概念 | 解释 |
|------|------|
| **Monorepo** | 多个相关的包放在同一个 Git 仓库管理 |
| **根 package.json** | 管理整个项目的脚本和开发依赖，不发布 |
| **子包 package.json** | 定义具体包的信息，会发布到 npm |
| **pnpm-workspace.yaml** | 告诉 pnpm 哪些目录是独立的包 |
| **workspace:*** | 引用本地包而不是从 npm 下载 |
| **主要优势** | 代码共享、统一配置、原子提交、按需安装 |
| **主要挑战** | 仓库体积大、权限管理、构建时间 |

---

## 🚀 下一步

现在你理解了 Vue 3 的项目结构，可以开始深入学习源码了：

1. **从 `packages/reactivity` 开始** - 最核心、最独立的包
2. **然后学习 `packages/runtime-core`** - 理解组件和虚拟 DOM
3. **最后学习 `packages/compiler-core`** - 理解模板编译

每个包都是相对独立的，可以单独学习！
