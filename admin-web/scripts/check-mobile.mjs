import { readFile } from 'node:fs/promises'
import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc'

const mobile = new URL('../../mobile-app/', import.meta.url)
async function read(path) {
  return readFile(new URL(path, mobile), 'utf8')
}

const manifest = JSON.parse(await read('manifest.json'))
const pages = JSON.parse(await read('pages.json')).pages
if (manifest.vueVersion !== '3' || !Array.isArray(pages) || pages.length === 0) {
  throw new Error('Expected a Vue 3 Uni-app project with at least one declared page')
}

for (const filename of ['App.vue', ...pages.map((page) => page.path + '.vue')]) {
  const { descriptor, errors } = parse(await read(filename), { filename })
  if (errors.length) throw new Error(filename + ': ' + errors.join(', '))
  const script = descriptor.script || descriptor.scriptSetup
    ? compileScript(descriptor, { id: filename })
    : undefined
  if (descriptor.template) {
    const template = compileTemplate({
      source: descriptor.template.content,
      filename,
      id: filename,
      compilerOptions: { bindingMetadata: script?.bindings },
    })
    if (template.errors.length) throw new Error(filename + ': ' + template.errors.join(', '))
  }
  console.log(filename + ' OK')
}
