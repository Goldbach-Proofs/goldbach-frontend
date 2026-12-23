import { useState, useEffect } from 'react'
import { Copy, ArrowUpRight, Check } from 'lucide-react'
import { tr } from '../../js/config.mjs'
import { safeLink } from '../../js/frontend.mjs'

export function CommunityEntrance({ group, inline = false }) {
  const core = group.kind === 'core'
  const label = core ? group.title : group.label
  const url = safeLink(group.qr_url)
  const [failed, setFailed] = useState(null)
  const [notice, setNotice] = useState('')
  const qq = group.kind === 'qq' && String(group.number || '').match(/\b\d{5,12}\b/)?.[0]
  const [copyState, setCopyState] = useState('idle')
  useEffect(() => {
    if (copyState !== 'done') return
    const timeout = setTimeout(() => {
      setCopyState('idle')
      setNotice('')
    }, 1900)
    return () => clearTimeout(timeout)
  }, [copyState])
  async function copy() {
    if (copyState === 'busy') return
    setNotice('')
    setCopyState('busy')
    try {
      await navigator.clipboard.writeText(qq)
      setCopyState('done')
      setNotice(tr('已复制，在 QQ 搜群时粘贴即可。', 'Copied. Paste in QQ’s group search.'))
    } catch {
      setCopyState('idle')
      setNotice(tr('请选中上方群号手动复制。', 'Select the group number above to copy it.'))
    }
  }
  return (
    <article className="group-door" id={inline ? undefined : core ? 'core-team' : group.kind + '-discussion'}>
      <div>
        <h2>{label}</h2>
        <p>{core ? group.short_desc : group.name}</p>
        {!core && group.number && <strong>{group.number}</strong>}
        <small>
          {core ? (inline ? group.intro : group.caption) : group.validity !== group.number && group.validity}
        </small>
        <div className="group-actions">
          {qq && (
            <button type="button" onClick={copy} aria-busy={copyState === 'busy'}>
              {copyState === 'done' ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
              {tr('复制群号', 'Copy ID')}
            </button>
          )}
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer">
              {tr('打开二维码', 'Open QR')}
              <ArrowUpRight size={15} aria-hidden />
            </a>
          )}
        </div>
        <div role="status">{notice}</div>
      </div>
      {url &&
        (failed === url ? (
          <span>{tr('二维码加载失败，可尝试打开原图。', 'QR not loaded. Open the original image.')}</span>
        ) : (
          <img
            src={url}
            alt={group.alt || group.caption || label}
            width="168"
            height="168"
            loading={inline ? 'lazy' : 'eager'}
            onError={() => setFailed(url)}
          />
        ))}
    </article>
  )
}
