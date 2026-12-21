// moving between the booth and the gallery without reloading the page, so
// the bluetooth printer stays paired (a reload forgets it)
const EVENT = 'booth-navigate'

export function navigate(path: string) {
  if (window.location.pathname === path) return
  window.history.pushState(null, '', path)
  window.dispatchEvent(new Event(EVENT))
  window.scrollTo(0, 0)
}

export function onNavigate(listen: (path: string) => void): () => void {
  const update = () => listen(window.location.pathname)
  window.addEventListener(EVENT, update)
  window.addEventListener('popstate', update)
  return () => {
    window.removeEventListener(EVENT, update)
    window.removeEventListener('popstate', update)
  }
}

// a link that navigates in the page; ctrl/cmd-click still opens a new tab
export function inPage(path: string) {
  return {
    href: path,
    onClick: (event: { preventDefault(): void; metaKey: boolean; ctrlKey: boolean }) => {
      if (event.metaKey || event.ctrlKey) return
      event.preventDefault()
      navigate(path)
    },
  }
}
