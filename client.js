/**
 * dsh-custom-look — Client half（浏览器半边）
 *
 * 以 __ModuleLoader__ 免构建格式编写。真正干活的部分：
 *  - 壁纸：注入 z-index:-1 的固定背景层，并用 ctx.theme.overrideTokens()
 *    把主画布 / 侧栏 / 抬升面改成半透明（毛玻璃），卸载时 disposer 全量还原。
 *  - 开机动画：应用启动（本模块 apply 执行）时铺满窗口播一段 CSS 片头，
 *    时长与开关可配置，右上角「跳过」。
 *  - 设置页：通过 ctx.slots.inject('settings.section', ...) 注册独立分节。
 *  - 持久化：全部经 Host 半边（fetch /dsh-custom-look/*），不依赖浏览器存储。
 */
window.__ModuleLoader__.load({
  id: 'dsh-custom-look',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const BASE = '/dsh-custom-look'
    const SOURCE_ID = 'dsh-custom-look'
    const STYLE_ID = 'dsh-custom-look-style'
    const LAYER_ID = 'dsh-custom-look-wallpaper'
    const BOOT_ID = 'dsh-custom-look-boot'
    const SECTION_ID = 'custom-look'

    const DEFAULT_VALUE = {
      wallpaper: {
        enabled: false,
        source: 'preset',
        presetId: 'aurora',
        file: '',
        fit: 'cover',
        opacity: 70,
        blur: 20,
        dim: 10,
        history: [],
      },
      boot: {
        enabled: true,
        duration: 3,
        showSkip: true,
      },
    }

    // 内置渐变壁纸（选择即用，无需图片文件）
    const PRESETS = [
      { id: 'aurora', name: '极光', css: 'radial-gradient(120% 120% at 20% 20%, #0f2b5b 0%, #1b3a7a 35%, #2a2f6e 60%, #141a3a 100%)' },
      { id: 'ocean', name: '深海', css: 'linear-gradient(160deg, #04121f 0%, #06324d 45%, #0a4d6e 100%)' },
      { id: 'forest', name: '森林', css: 'linear-gradient(150deg, #071f16 0%, #0d3b2a 55%, #14513a 100%)' },
      { id: 'sunset', name: '日落', css: 'linear-gradient(150deg, #3a0f2e 0%, #6e1f3f 40%, #c2543a 100%)' },
      { id: 'graphite', name: '石墨', css: 'linear-gradient(160deg, #1a1a1c 0%, #2c2c30 55%, #3a3a40 100%)' },
      { id: 'sakura', name: '樱粉', css: 'linear-gradient(160deg, #4a1e3c 0%, #8a3a5e 50%, #d98ba0 100%)' },
    ]

    const CSS = `
#${LAYER_ID}{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden;background:#000}
#${LAYER_ID} .wp-media{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;transform-origin:50% 50%}
#${LAYER_ID} .wp-tint{position:absolute;inset:0;pointer-events:none}
#${BOOT_ID}{position:fixed;inset:0;z-index:2147483000;overflow:hidden;background:radial-gradient(140% 120% at 28% 40%, #16265c 0%, #0a1230 50%, #050a1e 100%);font-family:system-ui,-apple-system,'Segoe UI',Roboto,'Microsoft YaHei',sans-serif;transition:opacity .55s ease}
#${BOOT_ID}.cl-fade{opacity:0}
.cl-boot-hero{position:absolute;right:0;bottom:0;height:100%;max-width:64%;object-fit:contain;object-position:right bottom;pointer-events:none;filter:drop-shadow(0 0 42px rgba(80,140,255,.28))}
.cl-boot-content{position:absolute;left:7vw;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;z-index:2;max-width:44%}
.cl-boot-title{font-size:56px;font-weight:800;letter-spacing:2px;color:#fff;opacity:0;animation:clRise .7s ease .1s forwards;text-shadow:0 0 34px rgba(120,170,255,.55)}
.cl-boot-title em{font-style:normal;background:linear-gradient(90deg,#9cc3ff,#4d7cfe);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.cl-boot-sub{margin-top:14px;font-size:14px;letter-spacing:.5em;color:rgba(200,220,255,.72);opacity:0;animation:clRise .7s ease .32s forwards}
.cl-boot-bar{margin-top:32px;width:260px;height:4px;border-radius:4px;background:rgba(255,255,255,.12);overflow:hidden}
.cl-boot-bar>i{display:block;height:100%;width:0;border-radius:4px;background:linear-gradient(90deg,#7aa7ff,#22d3ee)}
.cl-boot-skip{position:absolute;top:20px;right:24px;padding:7px 16px;font-size:12px;color:rgba(220,235,255,.75);background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:999px;cursor:pointer;transition:all .2s;z-index:3}
.cl-boot-skip:hover{color:#fff;background:rgba(255,255,255,.16)}
.cl-particle{position:absolute;border-radius:50%;background:rgba(160,200,255,.9);pointer-events:none;animation:clFloat linear infinite}
@keyframes clRise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
@keyframes clFloat{0%{opacity:0;transform:translateY(0)}10%{opacity:.9}90%{opacity:.55}100%{opacity:0;transform:translateY(-62vh)}}
.cl-field{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:11px 0;border-bottom:1px solid var(--dsw-alias-border, rgba(0,0,0,.08))}
.cl-field:last-child{border-bottom:none}
.cl-label{font-size:13px}
.cl-label small{display:block;color:var(--dsw-alias-text3, #888);font-weight:400}
.cl-hint{font-size:12px;color:var(--dsw-alias-text3, #888)}
.cl-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.cl-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;font-size:12px;border-radius:8px;border:1px solid var(--dsw-alias-border, rgba(0,0,0,.12));background:transparent;cursor:pointer}
.cl-chip[data-on="1"]{border-color:var(--dsw-alias-accent,#4d7cfe);color:var(--dsw-alias-accent,#4d7cfe)}
.cl-swatch{width:34px;height:34px;border-radius:9px;cursor:pointer;border:2px solid transparent;background:#000}
.cl-swatch[data-on="1"]{border-color:var(--dsw-alias-accent,#4d7cfe)}
.cl-range{width:130px;accent-color:var(--dsw-alias-accent,#4d7cfe)}
input.cl-toggle{position:absolute;opacity:0;width:0;height:0}
.cl-toggle+span{position:relative;display:inline-block;width:40px;height:22px;border-radius:999px;background:rgba(120,130,150,.35);cursor:pointer;transition:background .2s}
.cl-toggle+span::after{content:'';position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .2s}
.cl-toggle:checked+span{background:var(--dsw-alias-accent,#4d7cfe)}
.cl-toggle:checked+span::after{transform:translateX(18px)}
.cl-hist{width:52px;height:32px;border-radius:7px;background-size:cover;background-position:center;border:2px solid transparent;cursor:pointer}
.cl-hist[data-on="1"]{border-color:var(--dsw-alias-accent,#4d7cfe)}
`

    // ---------- 运行时 ----------
    function createRuntime(ctx) {
      let value = structuredClone(DEFAULT_VALUE)
      let tokenDisposer = null
      let layerEl = null
      let bootEl = null
      let bootTimer = null
      let bootRaf = null
      let saveTimer = null
      let changeSeq = 0
      const listeners = new Set()

      const notify = () => {
        for (const fn of listeners) fn()
      }
      const get = () => value
      const subscribe = (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      }

      function patch(partial) {
        changeSeq += 1
        value = {
          ...value,
          wallpaper: { ...value.wallpaper, ...(partial.wallpaper || {}) },
          boot: { ...value.boot, ...(partial.boot || {}) },
        }
        applyWallpaper()
        applyBoot(false)
        notify()
        scheduleSave()
      }

      function adopt(next) {
        changeSeq += 1
        value = normalize(next)
        applyWallpaper()
        applyBoot(false)
        notify()
      }

      // ---------- 持久化 ----------
      async function save() {
        const seq = changeSeq
        try {
          await fetch(`${BASE}/state`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(value),
          })
          void seq
        } catch (error) {
          console.error('[dsh-custom-look] 保存失败', error)
        }
      }
      function scheduleSave() {
        if (saveTimer) clearTimeout(saveTimer)
        saveTimer = setTimeout(() => {
          saveTimer = null
          void save()
        }, 320)
      }

      async function load() {
        try {
          const response = await fetch(`${BASE}/state`, {
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const answer = await response.json()
          adopt(answer)
        } catch (error) {
          console.error('[dsh-custom-look] 读取设置失败', error)
          applyWallpaper()
          applyBoot(true)
          notify()
        }
      }

      async function upload(file) {
        try {
          const response = await fetch(
            `${BASE}/upload?name=${encodeURIComponent(file.name || 'wallpaper')}`,
            {
              method: 'POST',
              headers: { 'content-type': file.type || 'application/octet-stream' },
              body: file,
            },
          )
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const answer = await response.json()
          if (answer && answer.state) adopt(answer.state)
        } catch (error) {
          console.error('[dsh-custom-look] 上传失败', error)
        }
      }

      // ---------- 壁纸 ----------
      function buildTokens(v) {
        const surface = v.opacity / 100
        const a = (x) => Number(x.toFixed(3))
        const light = `rgba(255,255,255,${a(surface)})`
        const dark = `rgba(21,21,23,${a(surface)})`
        const sideLight = `rgba(249,250,251,${a(surface)})`
        const sideDark = `rgba(27,27,28,${a(surface)})`
        const r1 = a(Math.min(0.985, Math.max(0.86, surface + 0.16)))
        const r2 = a(Math.min(0.99, Math.max(0.88, surface + 0.2)))
        const ov = a(Math.min(0.99, Math.max(0.9, surface + 0.24)))
        return {
          '--dsw-alias-bg-base': { light, dark },
          '--dsw-specific-sidebar-fill': { light: sideLight, dark: sideDark },
          '--dsw-alias-bg-layer-1': {
            light: `rgba(255,255,255,${r1})`,
            dark: `rgba(35,35,36,${r1})`,
          },
          '--dsw-alias-bg-layer-2': {
            light: `rgba(255,255,255,${r2})`,
            dark: `rgba(44,44,46,${r2})`,
          },
          '--dsw-alias-bg-overlay': {
            light: `rgba(233,236,242,${ov})`,
            dark: `rgba(97,102,107,${ov})`,
          },
        }
      }

      function wallpaperCss(v) {
        if (v.source === 'upload' && v.file) {
          return `url(${BASE}/wallpaper?f=${encodeURIComponent(v.file)})`
        }
        const preset = PRESETS.find((p) => p.id === v.presetId) || PRESETS[0]
        return preset.css
      }

      function ensureLayer() {
        if (layerEl) return layerEl
        const box = document.createElement('div')
        box.id = LAYER_ID
        box.setAttribute('aria-hidden', 'true')
        const media = document.createElement('div')
        media.className = 'wp-media'
        const tint = document.createElement('div')
        tint.className = 'wp-tint'
        box.appendChild(media)
        box.appendChild(tint)
        document.body.appendChild(box)
        layerEl = box
        return box
      }

      function removeLayer() {
        if (layerEl) {
          layerEl.remove()
          layerEl = null
        }
      }

      function disposeTokens() {
        if (tokenDisposer) {
          try {
            tokenDisposer()
          } catch {
            /* noop */
          }
          tokenDisposer = null
        }
      }

      function applyWallpaper() {
        const v = value.wallpaper
        if (!v.enabled) {
          disposeTokens()
          removeLayer()
          return
        }
        const box = ensureLayer()
        const media = box.querySelector('.wp-media')
        const tint = box.querySelector('.wp-tint')
        const isImage = v.source === 'upload' && v.file
        media.style.background = wallpaperCss(v)
        media.style.backgroundSize = v.fit === 'contain' ? 'contain' : 'cover'
        media.style.backgroundPosition = 'center'
        media.style.backgroundRepeat = 'no-repeat'
        media.style.filter = v.blur > 0 ? `blur(${v.blur}px)` : 'none'
        media.style.transform = v.blur > 0 ? 'scale(1.06)' : 'none'
        if (isImage) {
          // 图片型壁纸作为背景铺满；保留一层固定淡色底座避免黑边
          box.style.background = '#0b0f1c'
        } else {
          box.style.background = 'transparent'
        }
        tint.style.background =
          v.dim >= 0
            ? `rgba(0,0,0,${(v.dim / 100).toFixed(3)})`
            : `rgba(255,255,255,${(-v.dim / 100).toFixed(3)})`
        disposeTokens()
        try {
          tokenDisposer = ctx.theme.overrideTokens(SOURCE_ID, buildTokens(v))
        } catch (error) {
          console.error('[dsh-custom-look] 主题令牌覆盖失败', error)
        }
      }

      // ---------- 开机动画 ----------
      function showBoot() {
        const b = value.boot
        removeBoot()
        const box = document.createElement('div')
        box.id = BOOT_ID

        // 右侧：DeepSeek 娘立绘
        const hero = document.createElement('img')
        hero.className = 'cl-boot-hero'
        hero.alt = ''
        hero.src = `${BASE}/asset?f=boot-hero.png`
        hero.addEventListener('error', () => {
          hero.remove()
        })
        box.appendChild(hero)

        // 左侧：标题 + 副标题 + 进度条
        const content = document.createElement('div')
        content.className = 'cl-boot-content'
        const title = document.createElement('div')
        title.className = 'cl-boot-title'
        title.appendChild(document.createTextNode('Deep'))
        const em = document.createElement('em')
        em.textContent = 'Seek'
        title.appendChild(em)
        const sub = document.createElement('div')
        sub.className = 'cl-boot-sub'
        sub.textContent = '欢迎回来 · WELCOME BACK'
        const bar = document.createElement('div')
        bar.className = 'cl-boot-bar'
        const fill = document.createElement('i')
        bar.appendChild(fill)
        content.appendChild(title)
        content.appendChild(sub)
        content.appendChild(bar)
        box.appendChild(content)

        // 漂浮粒子
        for (let i = 0; i < 26; i++) {
          const p = document.createElement('span')
          p.className = 'cl-particle'
          const size = 2 + Math.random() * 4
          p.style.width = `${size}px`
          p.style.height = `${size}px`
          p.style.left = `${(Math.random() * 100).toFixed(2)}%`
          p.style.bottom = `${(-12 - Math.random() * 20).toFixed(1)}px`
          p.style.animationDuration = `${(4 + Math.random() * 5).toFixed(2)}s`
          p.style.animationDelay = `${(Math.random() * 3).toFixed(2)}s`
          box.appendChild(p)
        }

        if (b.showSkip) {
          const skip = document.createElement('button')
          skip.className = 'cl-boot-skip'
          skip.type = 'button'
          skip.textContent = '跳过'
          skip.addEventListener('click', () => dismissBoot())
          box.appendChild(skip)
        }
        document.body.appendChild(box)
        bootEl = box

        const durationMs = Math.max(1000, b.duration * 1000)
        const start = performance.now()
        const step = (now) => {
          const p = Math.min(1, (now - start) / durationMs)
          fill.style.width = `${(p * 100).toFixed(2)}%`
          if (p < 1) bootRaf = requestAnimationFrame(step)
        }
        bootRaf = requestAnimationFrame(step)
        bootTimer = setTimeout(() => dismissBoot(), durationMs)
      }

      function dismissBoot() {
        if (bootRaf) {
          cancelAnimationFrame(bootRaf)
          bootRaf = null
        }
        if (bootTimer) {
          clearTimeout(bootTimer)
          bootTimer = null
        }
        if (!bootEl) return
        bootEl.classList.add('cl-fade')
        const node = bootEl
        bootEl = null
        setTimeout(() => node.remove(), 520)
      }

      function removeBoot() {
        if (bootRaf) {
          cancelAnimationFrame(bootRaf)
          bootRaf = null
        }
        if (bootTimer) {
          clearTimeout(bootTimer)
          bootTimer = null
        }
        if (bootEl) {
          bootEl.remove()
          bootEl = null
        }
      }

      function applyBoot(forcePlay) {
        if (value.boot.enabled && forcePlay) showBoot()
        // 开关关闭或非启动时刻：仅清理
        if (!value.boot.enabled) removeBoot()
      }

      function dispose() {
        disposeTokens()
        removeLayer()
        removeBoot()
        if (saveTimer) clearTimeout(saveTimer)
      }

      return {
        get,
        subscribe,
        patch,
        adopt,
        load,
        upload,
        applyBoot,
        dispose,
        PRESETS,
      }
    }

    // ---------- 设置页 ----------
    function Toggle({ checked, onChange, label, hint }) {
      return h(
        'label',
        { className: 'cl-field' },
        h(
          'span',
          { className: 'cl-label' },
          label,
          hint ? h('small', null, hint) : null,
        ),
        h('span', { style: { position: 'relative', flex: 'none' } },
          h('input', {
            className: 'cl-toggle',
            type: 'checkbox',
            checked,
            onChange: (e) => onChange(e.target.checked),
          }),
          h('span', null),
        ),
      )
    }

    function Slider({ value, min, max, label, hint, onChange }) {
      return h(
        'div',
        { className: 'cl-field' },
        h('span', { className: 'cl-label' }, label, hint ? h('small', null, hint) : null),
        h(
          'span',
          { className: 'cl-row', style: { justifyContent: 'flex-end' } },
          h('input', {
            className: 'cl-range',
            type: 'range',
            min,
            max,
            value,
            onChange: (e) => onChange(Number(e.target.value)),
          }),
          h('span', { className: 'cl-hint', style: { minWidth: 28, textAlign: 'right' } }, value),
        ),
      )
    }

    function SettingsPage({ runtime }) {
      const [, force] = React.useReducer((x) => x + 1, 0)
      React.useEffect(() => runtime.subscribe(force), [runtime])
      const s = runtime.get()
      const wp = s.wallpaper
      const boot = s.boot
      const fileRef = React.useRef(null)

      const setWallpaper = (partial) => runtime.patch({ wallpaper: partial })
      const setBoot = (partial) => runtime.patch({ boot: partial })

      return h(
        'div',
        null,
        h('h3', null, '壁纸'),
        h(Toggle, {
          label: '启用壁纸',
          hint: '铺满整个窗口，面板自动半透明',
          checked: wp.enabled,
          onChange: (v) => setWallpaper({ enabled: v }),
        }),
        h('div', { className: 'cl-field' },
          h('span', { className: 'cl-label' }, '内置渐变', h('small', null, '选择即用')),
          h('div', { className: 'cl-row' },
            runtime.PRESETS.map((p) =>
              h('div', {
                key: p.id,
                className: 'cl-swatch',
                title: p.name,
                style: { background: p.css },
                'data-on': wp.source === 'preset' && wp.presetId === p.id ? '1' : '0',
                onClick: () => setWallpaper({ source: 'preset', presetId: p.id, enabled: true }),
              }),
            ),
          ),
        ),
        h('div', { className: 'cl-field' },
          h('span', { className: 'cl-label' }, '上传壁纸', h('small', null, 'JPG / PNG / WebP / GIF') ),
          h('div', { className: 'cl-row' },
            h('button', {
              className: 'cl-chip',
              type: 'button',
              onClick: () => fileRef.current && fileRef.current.click(),
            }, '选择文件'),
            h('input', {
              ref: fileRef,
              type: 'file',
              accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp',
              style: { display: 'none' },
              onChange: (e) => {
                const f = e.target.files && e.target.files[0]
                if (f) runtime.upload(f)
                e.target.value = ''
              },
            }),
            wp.source === 'upload' && wp.file
              ? h('span', { className: 'cl-hint' }, wp.file)
              : null,
          ),
        ),
        h('div', { className: 'cl-field' },
          h('span', { className: 'cl-label' }, '适配方式'),
          h('div', { className: 'cl-row' },
            h('button', {
              className: 'cl-chip',
              'data-on': wp.fit === 'cover' ? '1' : '0',
              type: 'button',
              onClick: () => setWallpaper({ fit: 'cover' }),
            }, '裁切铺满'),
            h('button', {
              className: 'cl-chip',
              'data-on': wp.fit === 'contain' ? '1' : '0',
              type: 'button',
              onClick: () => setWallpaper({ fit: 'contain' }),
            }, '完整显示'),
          ),
        ),
        h(Slider, {
          label: '面板不透明度',
          hint: '越低越透出壁纸',
          min: 25,
          max: 98,
          value: wp.opacity,
          onChange: (v) => setWallpaper({ opacity: v }),
        }),
        h(Slider, {
          label: '壁纸模糊',
          min: 0,
          max: 60,
          value: wp.blur,
          onChange: (v) => setWallpaper({ blur: v }),
        }),
        h(Slider, {
          label: '暗化遮罩',
          hint: '保证文字可读',
          min: -50,
          max: 70,
          value: wp.dim,
          onChange: (v) => setWallpaper({ dim: v }),
        }),
        wp.history && wp.history.length > 0
          ? h('div', { className: 'cl-field' },
              h('span', { className: 'cl-label' }, '最近使用'),
              h('div', { className: 'cl-row' },
                wp.history.slice(0, 8).map((it) => {
                  const bg =
                    it.source === 'upload' && it.file
                      ? `url(${BASE}/wallpaper?f=${encodeURIComponent(it.file)})`
                      : (PRESETS.find((p) => p.id === it.presetId) || PRESETS[0]).css
                  return h('div', {
                    key: it.key,
                    className: 'cl-hist',
                    title: it.label,
                    style: { backgroundImage: bg },
                    'data-on':
                      (wp.source === 'upload' && wp.file === it.file) ||
                      (wp.source === 'preset' && wp.presetId === it.presetId)
                        ? '1'
                        : '0',
                    onClick: () =>
                      setWallpaper(
                        it.source === 'upload'
                          ? { source: 'upload', file: it.file, enabled: true }
                          : { source: 'preset', presetId: it.presetId, enabled: true },
                      ),
                  })
                }),
              ),
            )
          : null,
        h('h3', { style: { marginTop: 18 } }, '开机动画'),
        h(Toggle, {
          label: '启动时播放',
          hint: '应用启动时铺满窗口播放片头',
          checked: boot.enabled,
          onChange: (v) => setBoot({ enabled: v }),
        }),
        h(Slider, {
          label: '片头时长',
          hint: '秒',
          min: 1,
          max: 10,
          value: boot.duration,
          onChange: (v) => setBoot({ duration: v }),
        }),
        h(Toggle, {
          label: '显示「跳过」按钮',
          checked: boot.showSkip,
          onChange: (v) => setBoot({ showSkip: v }),
        }),
        h('div', { className: 'cl-field' },
          h('span', { className: 'cl-label' }, '预览', h('small', null, '立即播一次片头')),
          h('button', {
            className: 'cl-chip',
            type: 'button',
            onClick: () => runtime.applyBoot(true),
          }, '播放'),
        ),
      )
    }

    return {
      name: 'dsh-custom-look',
      inject: ['slots', 'theme'],
      apply(ctx) {
        const runtime = createRuntime(ctx)
        ctx.effect(() => {
          const tag = document.createElement('style')
          tag.id = STYLE_ID
          tag.textContent = CSS
          const host = document.head ?? document.documentElement
          host.appendChild(tag)
          return () => {
            tag.remove()
            runtime.dispose()
          }
        })
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: SECTION_ID,
              order: 20,
              label: () => '壁纸与开机动画',
            },
            (props) => h(SettingsPage, Object.assign({}, props, { runtime })),
          ),
        )
        void runtime.load()
      },
    }
  },
})
