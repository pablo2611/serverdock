import { api, ApiError, get, q, type Entry, type Session } from '../api'
import { $, $$, html, put } from '../dom'
import { bytes, date } from '../format'
import { icon } from '../icons'
import { t } from '../prefs'
import { ask, empty, fail, toast, type Cleanup } from '../ui'

const join = (folder: string, name: string) => `${folder === '/' ? '' : folder}/${name}`

export function files(root: HTMLElement, start: string, session: Session): Cleanup {
  const path = '/' + start
  const go = (to: string) => { location.hash = `files${to.split('/').map(encodeURIComponent).join('/')}` }
  let entries: Entry[] = []

  const load = async () => {
    try {
      entries = (await get<{ entries: Entry[] }>(`/files?path=${q(path)}`)).entries
      if (root.isConnected) draw()
    } catch (error) {
      put(root, empty(t('No se puede abrir la carpeta', 'Cannot open this folder'), html`${(error as Error).message} <a href="#files">${t('Volver al inicio', 'Back to the start')}</a>`))
    }
  }

  function draw() {
    const parts = path.split('/').filter(Boolean)
    put(root, html`<div class="toolbar">
        <nav class="crumbs" aria-label="${t('Ruta', 'Path')}"><button data-go="/">${session.root}</button>${parts.map((p, i) => html`${icon('chevron')}<button data-go="/${parts.slice(0, i + 1).join('/')}">${p}</button>`)}</nav>
        <div class="row"><button class="button quiet" data-new="folder">${icon('newFolder')}${t('Carpeta', 'Folder')}</button><button class="button quiet" data-new="file">${icon('newFile')}${t('Archivo', 'File')}</button>
        <button class="button" id="pick">${icon('upload')}${t('Subir', 'Upload')}</button><input type="file" multiple hidden></div></div>
      <div class="panel flush drop">${entries.length ? html`<table class="files"><thead><tr><th>${t('Nombre', 'Name')}</th><th class="n">${t('Tamaño', 'Size')}</th><th>${t('Modificado', 'Modified')}</th><th><span class="sr">${t('Acciones', 'Actions')}</span></th></tr></thead><tbody>
        ${entries.map((e, i) => html`<tr><td><button class="name" data-open="${i}">${icon(e.link ? 'link' : e.directory ? 'folder' : 'file')}<span>${e.name}</span></button></td><td class="n">${!e.directory && bytes(e.size)}</td><td class="muted">${date(e.modified)}</td>
          <td class="actions">${!e.directory && html`<a class="icon" href="/api/files/download?path=${q(join(path, e.name))}" download title="${t('Descargar', 'Download')}" aria-label="${t('Descargar', 'Download')} ${e.name}">${icon('download')}</a>`}<button class="icon" data-rename="${i}" title="${t('Cambiar nombre', 'Rename')}" aria-label="${t('Cambiar nombre', 'Rename')} ${e.name}">${icon('rename')}</button><button class="icon" data-delete="${i}" title="${t('Eliminar', 'Delete')}" aria-label="${t('Eliminar', 'Delete')} ${e.name}">${icon('trash')}</button></td></tr>`)}</tbody></table>`
        : empty(t('Esta carpeta está vacía', 'This folder is empty'), t('Arrastra archivos aquí o usa Subir.', 'Drag files here or use Upload.'))}</div>`)

    const input = $<HTMLInputElement>('input[type=file]', root), drop = $('.drop', root)
    $$('[data-go]', root).forEach(b => { b.onclick = () => go(b.dataset.go!) })
    $$('[data-new]', root).forEach(b => { b.onclick = () => create(b.dataset.new === 'folder') })
    $$('[data-open]', root).forEach(b => { b.onclick = () => { const e = entries[Number(b.dataset.open)]; if (e.directory) go(join(path, e.name)); else void edit(e) } })
    $$('[data-rename]', root).forEach(b => { b.onclick = () => rename(entries[Number(b.dataset.rename)]) })
    $$('[data-delete]', root).forEach(b => { b.onclick = () => remove(entries[Number(b.dataset.delete)]) })
    $('#pick', root).onclick = () => input.click()
    input.onchange = () => upload([...input.files!])
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over') }
    drop.ondragleave = e => { if (!drop.contains(e.relatedTarget as Node)) drop.classList.remove('over') }
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); void upload([...e.dataTransfer!.files]) }
  }

  async function attempt(work: () => Promise<unknown>, done: string) {
    try { await work(); toast(done) } catch (error) { fail(error) }
    await load()
  }
  async function create(directory: boolean) {
    const name = await ask({ title: directory ? t('Nueva carpeta', 'New folder') : t('Nuevo archivo', 'New file'), field: { label: t('Nombre', 'Name') }, action: t('Crear', 'Create') })
    if (name) await attempt(() => api('POST', '/files', { path, name, directory }), t(`${name} creado`, `${name} created`))
  }
  async function rename(e: Entry) {
    const name = await ask({ title: t('Cambiar nombre', 'Rename'), field: { label: t('Nombre nuevo', 'New name'), value: e.name }, action: t('Cambiar', 'Rename') })
    if (name && name !== e.name) await attempt(() => api('PATCH', '/files', { path: join(path, e.name), name }), t('Nombre cambiado', 'Renamed'))
  }
  async function remove(e: Entry) {
    const answer = await ask({ title: t(`¿Eliminar ${e.name}?`, `Delete ${e.name}?`), action: t('Eliminar', 'Delete'), danger: true,
      body: html`<p>${e.directory && !e.link ? t('Se borrará la carpeta con todo su contenido. No se puede deshacer.', 'The folder and everything in it will be deleted. This cannot be undone.') : t('No se puede deshacer.', 'This cannot be undone.')}</p>` })
    if (answer !== null) await attempt(() => api('DELETE', `/files?path=${q(join(path, e.name))}`), t(`${e.name} eliminado`, `${e.name} deleted`))
  }
  async function upload(list: File[]) {
    for (const file of list) {
      const send = (overwrite: boolean) => {
        const form = new FormData()
        form.append('file', file)
        return api('POST', `/files/upload?path=${q(path)}&overwrite=${overwrite}`, form)
      }
      if (file.size > session.max_upload_mb * 1024 * 1024) { fail(new ApiError(413, 'upload_too_large')); continue }
      try {
        try { await send(false) } catch (error) {
          if (!(error instanceof ApiError && error.code === 'exists')) throw error
          if (await ask({ title: t(`¿Reemplazar ${file.name}?`, `Replace ${file.name}?`), body: html`<p>${t('Ya hay un archivo con ese nombre. Se perderá su contenido actual.', 'A file with that name already exists. Its current content will be lost.')}</p>`, action: t('Reemplazar', 'Replace'), danger: true }) === null) continue
          await send(true)
        }
        toast(t(`${file.name} subido`, `${file.name} uploaded`))
      } catch (error) { fail(error) }
    }
    await load()
  }

  async function edit(e: Entry) {
    const target = join(path, e.name)
    let file: { content: string; version: string }
    try { file = await get(`/files/content?path=${q(target)}`) } catch (error) { return fail(error) }
    // A textarea normalises line endings; put the original ones back when saving.
    const crlf = file.content.includes('\r\n')
    const dialog = document.createElement('dialog')
    dialog.className = 'editor'
    put(dialog, html`<header><h2>${e.name}</h2><span class="muted" role="status"></span><div class="row"><button class="button quiet" data-close>${t('Cerrar', 'Close')}</button><button class="button" data-save disabled>${t('Guardar', 'Save')}</button></div></header><textarea spellcheck="false" autocapitalize="off" aria-label="${e.name}"></textarea>`)
    document.body.append(dialog)
    const area = $<HTMLTextAreaElement>('textarea', dialog), saveButton = $<HTMLButtonElement>('[data-save]', dialog), status = $('[role=status]', dialog)
    area.value = file.content
    let saved = area.value
    const dirty = () => area.value !== saved
    const mark = () => { saveButton.disabled = !dirty(); status.textContent = dirty() ? t('Sin guardar', 'Unsaved') : '' }
    const save = async () => {
      if (!dirty()) return
      const text = area.value
      saveButton.disabled = true
      try {
        const result = await api<{ version: string }>('PUT', '/files/content', { path: target, content: crlf ? text.replace(/\n/g, '\r\n') : text, version: file.version })
        file.version = result.version
        saved = text
        toast(t('Guardado', 'Saved'))
      } catch (error) { fail(error) }
      mark()
    }
    const close = async () => {
      if (dirty() && await ask({ title: t('¿Descartar los cambios?', 'Discard your changes?'), action: t('Descartar', 'Discard'), danger: true }) === null) return
      dialog.close()
    }
    area.oninput = mark
    area.onkeydown = event => { if (event.key === 's' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save() } }
    saveButton.onclick = save
    $('[data-close]', dialog).onclick = close
    dialog.oncancel = event => { if (event.target !== dialog) return; event.preventDefault(); void close() }
    dialog.onclose = () => { dialog.remove(); void load() }
    dialog.showModal()
    area.focus()
    area.setSelectionRange(0, 0)
  }

  void load()
  return () => { $$<HTMLDialogElement>('dialog.editor').forEach(d => d.remove()) }
}
