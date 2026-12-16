"use client"

import { useRef } from "react"

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Start in the first control that is not a "?" help button. Its tooltip opens on focus, so landing there would
 * make the first Escape close the tooltip instead of the sheet or dialog. Falls back to the overlay itself.
 */
function focusFirstControl(event: Event) {
  const root = event.target
  if (!(root instanceof HTMLElement)) return
  const first = [...root.querySelectorAll<HTMLElement>(TABBABLE)].find(el => el.getClientRects().length && !el.closest("[inert]"))
  if (!first?.hasAttribute("data-help-trigger")) return
  event.preventDefault()
  const next = [...root.querySelectorAll<HTMLElement>(TABBABLE)]
    .find(el => el.getClientRects().length && !el.closest("[inert]") && !el.hasAttribute("data-help-trigger"))
  ;(next ?? root).focus({ preventScroll: true })
}

/** Controlled overlays often have no Radix Trigger. Remember the actual focused control for this layer. */
export function useOverlayFocus(open?: (event: Event) => void, close?: (event: Event) => void) {
  const trigger = useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus(event: Event) {
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      open?.(event)
      if (!event.defaultPrevented) focusFirstControl(event)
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
