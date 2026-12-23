// Apply language and theme before the first paint, including on deep links.
(() => {
  const root = document.documentElement
  const lang = new URLSearchParams(location.search).get('lang')
  root.lang = (lang === 'zh' || (lang !== 'en' && navigator.language.startsWith('zh'))) ? 'zh-CN' : 'en'
  let mode
  try { mode = localStorage.getItem('goldbach-theme') } catch {}
  root.dataset.theme = mode === 'dark' || mode === 'light'
    ? mode : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'

  // Coming from another page of this site: keep that page on screen until this
  // one has rendered, then open from the link that was followed, or close
  // towards it when going back.
  const clear = () => {
    delete root.dataset.pageShift
    delete root.dataset.arriving
    root.style.removeProperty('--origin')
  }
  addEventListener('pagereveal', (event) => {
    clear()
    const view = event.viewTransition
    if (!view) return
    if (root.dataset.effects === 'low') {
      view.ready.catch(() => {})
      view.skipTransition()
      return
    }
    const { activation, currentEntry } = window.navigation ?? {}
    const back = activation?.navigationType === 'traverse' && activation.from?.index > currentEntry.index
    root.dataset.pageShift = back ? 'return' : 'open'
    let press
    try { press = sessionStorage.getItem('goldbach-press:' + (back ? currentEntry : activation?.from)?.key) } catch {}
    if (press) root.style.setProperty('--origin', press)
    if (!document.getElementById('main')) {
      root.dataset.arriving = ''
      const start = performance.now()
      requestAnimationFrame(function wait(now) {
        // One frame after the content, so that laying it out never cuts the motion short.
        const ready = document.getElementById('main') || now - start > 700
        requestAnimationFrame(ready ? () => { delete root.dataset.arriving } : wait)
      })
    }
    view.ready.catch(() => {})
    view.finished.then(clear, clear)
  })
})()
