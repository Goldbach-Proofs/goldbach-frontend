import { useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Feather, Gauge, MonitorCog, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { tr } from '../js/config.mjs'
import { effectsState, setEffectsMode, subscribeEffects } from '../js/effects.mjs'
import { openDialog } from '../js/origin.mjs'

const levels = {
  auto: tr('自动', 'Auto'),
  high: tr('高画质', 'High'),
  balanced: tr('均衡', 'Balanced'),
  low: tr('低特效', 'Low'),
}
const choices = [
  ['auto', MonitorCog, tr('根据设备性能自动选择', 'Choose based on this device')],
  ['high', Sparkles, tr('完整星空、流光与页面转场', 'Full star field, light trails and transitions')],
  ['balanced', SlidersHorizontal, tr('保留动效，降低绘制负担', 'Keep motion with lighter graphics')],
  ['low', Feather, tr('关闭装饰动效，单位墙分页', 'Static scenes and paged logos')],
]
const label = tr('特效设置', 'Effects settings')

export function EffectsControl() {
  const { level, mode, reduced, saveData, hardware, saved } = useSyncExternalStore(subscribeEffects, effectsState)
  const dialog = useRef(null)
  const [open, setOpen] = useState(false)
  const active = tr('当前 · ', 'Active · ') + levels[level]
  function show(event) {
    const trigger = event.currentTarget
    const box = trigger.getBoundingClientRect()
    const el = dialog.current
    el.style.setProperty('--trigger-right', document.documentElement.clientWidth - box.right + 'px')
    el.style.setProperty('--trigger-bottom', box.bottom + 'px')
    openDialog(el, trigger)
    el.querySelector('input:checked')?.focus({ preventScroll: true })
    setOpen(true)
  }
  return (
    <>
      <button
        type="button"
        className="effects-toggle util-icon"
        data-effects-toggle=""
        aria-haspopup="dialog"
        aria-controls="effects-dialog"
        aria-expanded={open}
        aria-label={label}
        title={label + ' · ' + (mode === 'auto' ? levels.auto + ' / ' : '') + levels[level]}
        onClick={show}
      >
        <Gauge size={17} aria-hidden />
      </button>
      {createPortal(
        <dialog
          id="effects-dialog"
          className="effects-dialog"
          ref={dialog}
          aria-labelledby="effects-title"
          onClose={() => setOpen(false)}
          onClick={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.close()
          }}
        >
          <div className="effects-sheet">
            <div className="effects-heading">
              <h2 id="effects-title">{label}</h2>
              <span role="status">{active}</span>
              <button type="button" aria-label={tr('关闭', 'Close')} onClick={() => dialog.current.close()}>
                <X size={18} aria-hidden />
              </button>
            </div>
            <fieldset aria-labelledby="effects-title">
              {choices.map(([id, Icon, description]) => (
                <label key={id} className="effects-option">
                  <Icon size={19} aria-hidden />
                  <span>
                    <strong>{levels[id]}</strong>
                    <small id={'effects-hint-' + id}>
                      {id === 'auto' && saveData
                        ? tr('节省流量已开启，自动采用低特效', 'Data Saver is on. Auto uses Low.')
                        : description + (id === 'auto' ? ' · ' + levels[hardware] : '')}
                    </small>
                  </span>
                  <input
                    type="radio"
                    name="effects"
                    aria-label={levels[id]}
                    aria-describedby={'effects-hint-' + id}
                    value={id}
                    checked={mode === id}
                    onChange={() => setEffectsMode(id)}
                  />
                </label>
              ))}
            </fieldset>
            <p aria-live="polite">
              {reduced
                ? tr(
                    '系统已开启“减少动态效果”。当前使用低特效，关闭系统设置后恢复所选档位。',
                    'Reduced motion is on. Low stays active until you turn it off in system settings.',
                  )
                : tr('切换后全站立即生效。', 'Changes take effect across the site.')}
              {!saved && tr('浏览器无法保存，仅本页有效。', ' Storage unavailable. This page only.')}
            </p>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
