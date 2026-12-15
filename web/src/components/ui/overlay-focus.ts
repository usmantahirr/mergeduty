"use client"

import { useRef } from "react"

/** Controlled overlays often have no Radix Trigger. Remember the actual focused control for this layer. */
export function useOverlayFocus(open?: (event: Event) => void, close?: (event: Event) => void) {
  const trigger = useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus(event: Event) {
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      open?.(event)
    },
    onCloseAutoFocus(event: Event) {
      close?.(event)
      const el = trigger.current
      if (event.defaultPrevented || !el?.isConnected || el === document.body || el.closest("[inert]")) return
      event.preventDefault()
      el.focus({ preventScroll: true })
    },
  }
}
