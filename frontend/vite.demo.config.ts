import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// Packs the demo into one HTML file, so it opens with a double click.
const singleFile: Plugin = {
  name: 'single-file',
  enforce: 'post',
  // Last, once Vite has resolved its own markers in the code.
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const icon = `data:image/svg+xml;base64,${readFileSync('public/favicon.svg').toString('base64')}`
      let script = '', style = ''
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk') script += file.code
        else if (name.endsWith('.css')) style += file.source
        else continue
        delete bundle[name]
      }
      const page = bundle['demo.html']
      if (page?.type !== 'asset') throw new Error('demo.html was not built')
      script = script.replaceAll('/favicon.svg', icon).replaceAll('</script', '<\\/script')
      page.source = String(page.source)
        .replace(/<script type="module".*?<\/script>|<link rel="(stylesheet|modulepreload)".*?>/gs, '')
        .replace('</head>', () => `<link rel="icon" href="${icon}"><style>${style}</style></head>`)
        .replace('</body>', () => `<script type="module">${script}</script></body>`)
      page.fileName = 'serverdock-demo.html'
    },
  },
}

export default defineConfig({
  mode: 'demo',
  publicDir: false,
  plugins: [singleFile],
  build: {
    outDir: 'dist-demo', assetsInlineLimit: Number.MAX_SAFE_INTEGER, cssCodeSplit: false, modulePreload: false,
    rolldownOptions: { input: 'demo.html', output: { codeSplitting: false } },
  },
})
