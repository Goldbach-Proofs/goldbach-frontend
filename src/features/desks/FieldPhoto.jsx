import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Maximize, X } from 'lucide-react'
import { tr } from '../../js/config.mjs'
import { openDialog } from '../../js/origin.mjs'
import restored from './hua-field-color.webp'
import original from './hua-field.jpg'

const caption = tr('华罗庚在农村讲解推广优选法', 'Hua Luogeng teaching optimization in the countryside')
const credit = tr('中国科学院数学与系统科学研究院', 'Academy of Mathematics and Systems Science, CAS')

export function FieldPhoto() {
  const dialog = useRef(null)
  const [showOriginal, setShowOriginal] = useState(false)
  return (
    <div className="field-photo">
      <img src={restored} width="1628" height="966" alt="" fetchPriority="high" decoding="async" />
      <button
        type="button"
        className="field-caption"
        aria-haspopup="dialog"
        onClick={(event) => {
          setShowOriginal(false)
          openDialog(dialog.current, event.currentTarget)
        }}
      >
        <span>
          <strong>{caption}</strong>
          <small>
            {credit} · {tr('黑白原照经 AI 修复上色', 'AI restoration and colorization')}
          </small>
          <span className="sr-only">{tr('对照黑白原照', 'Compare with original')}</span>
        </span>
        <Maximize size={18} aria-hidden />
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          className="field-viewer"
          aria-label={caption}
          onClick={(event) => {
            if (event.target === event.currentTarget) dialog.current.close()
          }}
        >
          <div className="field-toolbar">
            <button type="button" aria-pressed={!showOriginal} onClick={() => setShowOriginal(false)}>
              {tr('AI 彩色复原', 'AI colorization')}
            </button>
            <button type="button" aria-pressed={showOriginal} onClick={() => setShowOriginal(true)}>
              {tr('黑白原照', 'Original photograph')}
            </button>
            <button type="button" aria-label={tr('关闭', 'Close')} onClick={() => dialog.current.close()}>
              <X size={21} aria-hidden />
            </button>
          </div>
          <img
            src={showOriginal ? original : restored}
            width="1628"
            height="966"
            alt={caption}
            loading="lazy"
            decoding="async"
          />
          <div className="field-credit">
            <span>
              {showOriginal
                ? caption
                : tr(
                    '原照经 AI 技术修复并上色，色彩和细节为推测复原。',
                    'AI restoration. Colors and details are estimates.',
                  )}
            </span>
            <a target="_blank" rel="noopener noreferrer" href="https://amss.cas.cn/ryszl/hlg/yxzl/">
              {credit} · {tr('影像资料', 'Photo archive')} ↗
            </a>
          </div>
        </dialog>,
        document.body,
      )}
    </div>
  )
}
