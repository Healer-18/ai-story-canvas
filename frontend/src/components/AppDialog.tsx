import React, { useEffect, useRef, useState } from 'react'
import { AlertTriangle, HelpCircle, Info, X } from 'lucide-react'

type DialogKind = 'confirm' | 'prompt' | 'alert'

interface DialogRequest {
  kind: DialogKind
  title: string
  message: string
  defaultValue?: string
  placeholder?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  resolve: (val: any) => void
}

let activeListener: ((req: DialogRequest | null) => void) | null = null
const queue: DialogRequest[] = []
let currentReq: DialogRequest | null = null

function dispatchNext() {
  if (currentReq || !activeListener) return
  currentReq = queue.shift() || null
  activeListener(currentReq)
}

function enqueue(req: DialogRequest) {
  queue.push(req)
  dispatchNext()
}

function closeCurrent(result: any) {
  const req = currentReq
  currentReq = null
  if (activeListener) activeListener(null)
  if (req) req.resolve(result)
  window.setTimeout(dispatchNext, 0)
}

export interface DialogOptions {
  title?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  placeholder?: string
}

/** 统一自定义确认框，替代浏览器原生 window.confirm */
export function appConfirm(message: string, options: DialogOptions = {}): Promise<boolean> {
  if (!activeListener) return Promise.resolve(window.confirm(message))
  const isDanger = options.danger ?? /删除|移除|清空|断开/.test(message)
  return new Promise<boolean>((resolve) => {
    enqueue({
      kind: 'confirm',
      title: options.title || (isDanger ? '请确认操作' : '确认继续'),
      message,
      confirmText: options.confirmText || '确定',
      cancelText: options.cancelText || '取消',
      danger: isDanger,
      resolve,
    })
  })
}

/** 统一自定义输入框，替代浏览器原生 window.prompt */
export function appPrompt(message: string, defaultValue = '', options: DialogOptions = {}): Promise<string | null> {
  if (!activeListener) return Promise.resolve(window.prompt(message, defaultValue))
  return new Promise<string | null>((resolve) => {
    enqueue({
      kind: 'prompt',
      title: options.title || '请输入内容',
      message,
      defaultValue,
      placeholder: options.placeholder || '',
      confirmText: options.confirmText || '确定',
      cancelText: options.cancelText || '取消',
      resolve,
    })
  })
}

/** 统一自定义提示框，替代浏览器原生 window.alert */
export function appAlert(message: string, options: DialogOptions = {}): Promise<void> {
  if (!activeListener) {
    window.alert(message)
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    enqueue({
      kind: 'alert',
      title: options.title || '提示',
      message,
      confirmText: options.confirmText || '知道了',
      resolve,
    })
  })
}

/** 挂载在 App 根节点的弹窗宿主，自动随 5 套配色同步切换 */
export const AppDialogHost: React.FC = () => {
  const [req, setReq] = useState<DialogRequest | null>(null)
  const [inputVal, setInputVal] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    activeListener = (next) => {
      setReq(next)
      if (next?.kind === 'prompt') {
        setInputVal(next.defaultValue || '')
      }
    }
    dispatchNext()
    return () => {
      activeListener = null
    }
  }, [])

  useEffect(() => {
    if (!req) return
    if (req.kind === 'prompt') {
      const t = window.setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 20)
      return () => window.clearTimeout(t)
    }
  }, [req])

  useEffect(() => {
    if (!req) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeCurrent(req.kind === 'confirm' ? false : req.kind === 'prompt' ? null : undefined)
      } else if (e.key === 'Enter' && req.kind !== 'prompt') {
        e.preventDefault()
        closeCurrent(req.kind === 'confirm' ? true : undefined)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [req])

  if (!req) return null

  const Icon = req.kind === 'alert' ? Info : req.danger ? AlertTriangle : HelpCircle

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={() => closeCurrent(req.kind === 'confirm' ? false : req.kind === 'prompt' ? null : undefined)}
    >
      <div
        className="glass-card w-full max-w-md overflow-hidden rounded-2xl border border-lineLight shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Icon className={`h-4 w-4 ${req.danger ? 'text-red-400' : 'text-sky-400'}`} />
            <span>{req.title}</span>
          </div>
          <button
            type="button"
            onClick={() => closeCurrent(req.kind === 'confirm' ? false : req.kind === 'prompt' ? null : undefined)}
            className="rounded-lg p-1 text-gray-400 transition hover:bg-white/[0.08] hover:text-white"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (req.kind === 'prompt') closeCurrent(inputVal)
            else if (req.kind === 'confirm') closeCurrent(true)
            else closeCurrent(undefined)
          }}
          className="space-y-4 px-5 py-4"
        >
          <p className="max-h-60 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-gray-200">{req.message}</p>

          {req.kind === 'prompt' && (
            <input
              ref={inputRef}
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder={req.placeholder}
              className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
            />
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {req.kind !== 'alert' && (
              <button
                type="button"
                onClick={() => closeCurrent(req.kind === 'confirm' ? false : null)}
                className="rounded-full border border-line bg-white/[0.04] px-4 py-1.5 text-xs text-gray-200 transition hover:bg-white/[0.1]"
              >
                {req.cancelText || '取消'}
              </button>
            )}
            <button
              type="submit"
              className={`rounded-full px-5 py-1.5 text-xs font-semibold transition ${
                req.danger
                  ? 'bg-red-500 text-white hover:bg-red-600'
                  : 'btn-aurora'
              }`}
            >
              {req.confirmText || '确定'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
